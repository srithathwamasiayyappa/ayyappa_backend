import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { PoojaFeatureFlagsService } from '../pooja-bookings/pooja-feature-flags.service';
import {
  CreatePrasadamBatchDto,
  CreateProductCategoryDto,
  CreateProductReservationDto,
  CreateTempleProductDto,
  QuoteProductReservationDto,
  RecordInventoryMovementDto,
  UpdateReservationStatusDto,
  UpdateTempleProductDto,
} from './dto/temple-operations.dto';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

@Injectable()
export class ProductsInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly featureFlags: PoojaFeatureFlagsService,
  ) {}

  // ============================================================================
  // MASTER PRODUCT CATEGORIES (ADMIN) & PUBLIC
  // ============================================================================

  async listCategories(includeInactive = false) {
    return this.prisma.productCategory.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
    });
  }

  async createCategory(dto: CreateProductCategoryDto, adminId: number, ipAddress?: string) {
    const existing = await this.prisma.productCategory.findFirst({
      where: { OR: [{ code: dto.code.toUpperCase() }, { slug: slugify(dto.slug) }] },
    });
    if (existing) throw new ConflictException('Product category code or slug already exists');

    const created = await this.prisma.productCategory.create({
      data: {
        code: dto.code.trim().toUpperCase(),
        slug: slugify(dto.slug),
        name: dto.name.trim(),
        parentId: dto.parentId ?? null,
        description: dto.description ?? null,
        imageUrl: dto.imageUrl ?? null,
        displayOrder: dto.displayOrder ?? 0,
        isActive: dto.isActive ?? true,
        translationsJson: dto.translationsJson ?? null,
      },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'CREATE_PRODUCT_CATEGORY',
        targetType: 'product_categories',
        targetId: String(created.id),
        detailsJson: JSON.stringify({ code: created.code, name: created.name }),
        ipAddress: ipAddress || null,
      },
    });

    return created;
  }

  // ============================================================================
  // PUBLIC TEMPLE PRODUCT & PRASADAM DISCOVERY
  // ============================================================================

  async listPublicTempleProducts(
    templeId: number,
    query: { categoryId?: number; isPrasadam?: boolean; freeOnly?: boolean },
  ) {
    const flags = await this.featureFlags.getFlags();
    if (!flags.product_catalogue_enabled) {
      throw new ForbiddenException('Temple product catalogue is currently disabled');
    }

    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }

    const products = await this.prisma.templeProduct.findMany({
      where: {
        templeId,
        status: 'PUBLISHED',
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.isPrasadam !== undefined ? { isPrasadam: query.isPrasadam } : {}),
        ...(query.freeOnly ? { pricingModel: 'FREE' } : {}),
      },
      include: {
        category: true,
        batches: {
          where: { status: 'ACTIVE' },
          orderBy: { expiresAt: 'asc' },
        },
      },
      orderBy: [{ id: 'asc' }],
    });

    const now = new Date();
    return products
      .map((p) => {
        // Filter out expired or recalled prasadam batches
        const validBatches = (p.batches || []).filter(
          (b) => b.status === 'ACTIVE' && b.remainingQty > 0 && (!b.expiresAt || b.expiresAt > now),
        );
        return {
          ...p,
          priceInr: Number(p.priceInr),
          batches: validBatches,
        };
      })
      .filter((p) => {
        if (!p.isPrasadam) return true;
        // If batches exist on a prasadam product, at least one valid batch must remain
        return (p.batches || []).length > 0 || p.availableStock > 0;
      });
  }

  async getPublicProductDetail(productId: number) {
    const product = await this.prisma.templeProduct.findUnique({
      where: { id: productId },
      include: { category: true, batches: { where: { status: 'ACTIVE' } } },
    });
    if (!product || product.status !== 'PUBLISHED') {
      throw new NotFoundException('Published temple product not found');
    }
    const temple = await this.prisma.temple.findUnique({ where: { id: product.templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }
    return {
      ...product,
      priceInr: Number(product.priceInr),
      temple: { id: temple.id, name: temple.name, city: temple.city, state: temple.state },
    };
  }

  // ============================================================================
  // DHARMAKARTHA PRODUCT & INVENTORY MANAGEMENT
  // ============================================================================

  async listTempleProducts(templeId: number) {
    return this.prisma.templeProduct.findMany({
      where: { templeId },
      include: { category: true, batches: { orderBy: { createdAt: 'desc' } } },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async createTempleProduct(templeId: number, userId: number, dto: CreateTempleProductDto) {
    const category = await this.prisma.productCategory.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) throw new NotFoundException('Product category not found');

    const pricingModel = dto.pricingModel || 'FIXED';
    const priceInr = pricingModel === 'FREE' ? 0 : (dto.priceInr ?? 0);
    if (priceInr < 0) throw new BadRequestException('Price cannot be negative');

    const baseSlug = slugify(dto.slug || dto.name) || `prod-${Date.now()}`;
    const initialStock = dto.initialStock ?? 0;

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.templeProduct.create({
        data: {
          templeId,
          categoryId: dto.categoryId,
          slug: `${baseSlug}-${Date.now().toString().slice(-4)}`,
          sku: dto.sku ?? null,
          name: dto.name.trim(),
          description: dto.description ?? null,
          imageUrl: dto.imageUrl ?? null,
          productType: dto.productType ?? 'PHYSICAL_PRODUCT',
          unit: dto.unit ?? 'PIECE',
          pricingModel,
          priceInr,
          maxQuantityPerDevotee: dto.maxQuantityPerDevotee ?? 5,
          availableStock: initialStock,
          reservedStock: 0,
          lowStockThreshold: dto.lowStockThreshold ?? 5,
          isPrasadam: dto.isPrasadam ?? ['FRESH_PRASADAM', 'PACKAGED_PRASADAM'].includes(dto.productType || ''),
          ingredients: dto.ingredients ?? null,
          allergens: dto.allergens ?? null,
          pickupInstructions: dto.pickupInstructions ?? null,
          status: dto.status ?? 'DRAFT',
          translationsJson: dto.translationsJson ?? null,
        },
        include: { category: true },
      });

      if (initialStock > 0) {
        await tx.templeInventoryMovement.create({
          data: {
            templeId,
            productId: product.id,
            movementType: 'STOCK_IN',
            quantityDelta: initialStock,
            previousStock: 0,
            resultingStock: initialStock,
            actorUserId: userId,
            reason: 'Initial opening stock',
          },
        });
      }

      return product;
    });
  }

  async updateTempleProduct(
    templeId: number,
    productId: number,
    dto: UpdateTempleProductDto,
  ) {
    const existing = await this.prisma.templeProduct.findUnique({ where: { id: productId } });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Temple product not found');
    }
    if (existing.status === 'SUSPENDED' && dto.status === 'PUBLISHED') {
      throw new BadRequestException('Suspended product can only be restored by Super Admin');
    }

    const pricingModel = dto.pricingModel ?? existing.pricingModel;
    const priceInr = pricingModel === 'FREE' ? 0 : (dto.priceInr ?? Number(existing.priceInr));

    return this.prisma.templeProduct.update({
      where: { id: productId },
      data: {
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        pricingModel,
        priceInr,
        ...(dto.maxQuantityPerDevotee !== undefined
          ? { maxQuantityPerDevotee: dto.maxQuantityPerDevotee }
          : {}),
        ...(dto.lowStockThreshold !== undefined
          ? { lowStockThreshold: dto.lowStockThreshold }
          : {}),
        ...(dto.pickupInstructions !== undefined
          ? { pickupInstructions: dto.pickupInstructions }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
      include: { category: true },
    });
  }

  async deleteOrArchiveProduct(templeId: number, productId: number) {
    const existing = await this.prisma.templeProduct.findUnique({ where: { id: productId } });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Temple product not found');
    }

    const resCount = await this.prisma.productReservation.count({ where: { productId } });
    if (resCount > 0) {
      const archived = await this.prisma.templeProduct.update({
        where: { id: productId },
        data: { status: 'ARCHIVED' },
      });
      return { action: 'ARCHIVED', product: archived };
    }

    await this.prisma.templeProduct.delete({ where: { id: productId } });
    return { action: 'DELETED', id: productId };
  }

  async createPrasadamBatch(
    templeId: number,
    productId: number,
    userId: number,
    dto: CreatePrasadamBatchDto,
  ) {
    const product = await this.prisma.templeProduct.findUnique({ where: { id: productId } });
    if (!product || product.templeId !== templeId) {
      throw new NotFoundException('Temple product not found');
    }

    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    const isExpired = Boolean(expiresAt && expiresAt <= new Date());

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.templeInventoryBatch.create({
        data: {
          templeId,
          productId,
          batchCode: dto.batchCode.trim(),
          preparedAt: dto.preparedAt ? new Date(dto.preparedAt) : new Date(),
          expiresAt,
          initialQty: dto.quantity,
          remainingQty: dto.quantity,
          status: isExpired ? 'EXPIRED' : 'ACTIVE',
        },
      });

      if (!isExpired) {
        const prev = product.availableStock;
        const next = prev + dto.quantity;
        await tx.templeProduct.update({
          where: { id: productId },
          data: { availableStock: next },
        });
        await tx.templeInventoryMovement.create({
          data: {
            templeId,
            productId,
            batchId: batch.id,
            movementType: 'STOCK_IN',
            quantityDelta: dto.quantity,
            previousStock: prev,
            resultingStock: next,
            actorUserId: userId,
            reason: `Prasadam batch ${batch.batchCode} received`,
          },
        });
      }

      return batch;
    });
  }

  async recordInventoryMovement(
    templeId: number,
    productId: number,
    userId: number,
    dto: RecordInventoryMovementDto,
  ) {
    const product = await this.prisma.templeProduct.findUnique({ where: { id: productId } });
    if (!product || product.templeId !== templeId) {
      throw new NotFoundException('Temple product not found');
    }

    const negativeTypes = ['DAMAGE', 'EXPIRY', 'RECALL'];
    const delta = negativeTypes.includes(dto.movementType)
      ? -Math.abs(dto.quantity)
      : dto.movementType === 'STOCK_IN' || dto.movementType === 'RETURN'
        ? Math.abs(dto.quantity)
        : dto.quantity;

    const resulting = product.availableStock + delta;
    if (resulting < 0) {
      throw new BadRequestException('Inventory adjustment would result in negative stock');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.templeProduct.update({
        where: { id: productId },
        data: { availableStock: resulting },
      });

      return tx.templeInventoryMovement.create({
        data: {
          templeId,
          productId,
          batchId: dto.batchId ?? null,
          movementType: dto.movementType,
          quantityDelta: delta,
          previousStock: product.availableStock,
          resultingStock: resulting,
          actorUserId: userId,
          reason: dto.reason.trim(),
        },
      });
    });
  }

  async listInventoryAndMovements(templeId: number) {
    const [products, movements] = await Promise.all([
      this.prisma.templeProduct.findMany({
        where: { templeId },
        include: { category: true, batches: true },
      }),
      this.prisma.templeInventoryMovement.findMany({
        where: { templeId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    return {
      products,
      lowStockAlerts: products.filter((p) => p.availableStock <= p.lowStockThreshold),
      movements,
    };
  }

  // ============================================================================
  // PRODUCT RESERVATIONS & PICKUP (ATOMIC STOCK CONCURRENCY)
  // ============================================================================

  async quoteReservation(dto: QuoteProductReservationDto) {
    const product = await this.prisma.templeProduct.findUnique({
      where: { id: dto.productId },
    });
    if (!product || product.templeId !== dto.templeId || product.status !== 'PUBLISHED') {
      throw new NotFoundException('Published temple product not found');
    }
    if (dto.quantity > product.maxQuantityPerDevotee) {
      throw new BadRequestException(
        `Maximum allowed quantity per devotee is ${product.maxQuantityPerDevotee}`,
      );
    }

    const unitPaise =
      product.pricingModel === 'FREE' ? 0 : Math.round(Number(product.priceInr) * 100);
    const totalPaise = unitPaise * dto.quantity;

    return {
      templeId: dto.templeId,
      productId: dto.productId,
      productName: product.name,
      quantity: dto.quantity,
      unitPriceInr: Number((unitPaise / 100).toFixed(2)),
      totalAmountInr: Number((totalPaise / 100).toFixed(2)),
      isFreeReservation: totalPaise === 0,
      availableStock: product.availableStock,
    };
  }

  async createReservation(userId: number, dto: CreateProductReservationDto) {
    const flags = await this.featureFlags.getFlags();
    if (!flags.product_catalogue_enabled) {
      throw new ForbiddenException('Product reservations are currently disabled');
    }

    const existingIdem = await this.prisma.productReservation.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existingIdem) {
      if (existingIdem.userId !== userId) throw new ConflictException('Idempotency key conflict');
      return existingIdem;
    }

    const temple = await this.prisma.temple.findUnique({ where: { id: dto.templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }

    const product = await this.prisma.templeProduct.findUnique({
      where: { id: dto.productId },
      include: { batches: true },
    });
    if (!product || product.templeId !== dto.templeId || product.status !== 'PUBLISHED') {
      throw new NotFoundException('Published product not found');
    }

    if (product.isPrasadam && !flags.prasadam_reservation_enabled) {
      throw new ForbiddenException('Prasadam reservations are currently disabled');
    }

    if (dto.quantity > product.maxQuantityPerDevotee) {
      throw new BadRequestException(
        `Quantity exceeds max limit of ${product.maxQuantityPerDevotee} per devotee`,
      );
    }

    const unitPaise =
      product.pricingModel === 'FREE' ? 0 : Math.round(Number(product.priceInr) * 100);
    const totalPaise = unitPaise * dto.quantity;
    const isFree = totalPaise === 0;

    if (!isFree && !flags.product_paid_reservation_enabled) {
      throw new ForbiddenException(
        'Paid product reservations are currently disabled pending M7 verification',
      );
    }

    if (isFree && !flags.product_free_reservation_enabled) {
      throw new ForbiddenException('Free product reservations are currently disabled');
    }

    if (dto.batchId) {
      const batch = (product.batches || []).find((b) => b.id === dto.batchId);
      if (
        !batch ||
        batch.status !== 'ACTIVE' ||
        (batch.expiresAt && batch.expiresAt <= new Date()) ||
        batch.remainingQty < dto.quantity
      ) {
        throw new ConflictException('Selected prasadam batch is expired, recalled, or out of stock');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      // Atomic conditional stock decrement
      const reserved = await tx.templeProduct.updateMany({
        where: {
          id: product.id,
          status: 'PUBLISHED',
          availableStock: { gte: dto.quantity },
        },
        data: {
          availableStock: { decrement: dto.quantity },
          reservedStock: { increment: dto.quantity },
        },
      });

      if (reserved.count === 0) {
        throw new ConflictException('Insufficient product stock available');
      }

      if (dto.batchId) {
        await tx.templeInventoryBatch.update({
          where: { id: dto.batchId },
          data: { remainingQty: { decrement: dto.quantity } },
        });
      }

      const reservation = await tx.productReservation.create({
        data: {
          reservationReference: `SA-PRD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          idempotencyKey: dto.idempotencyKey,
          userId,
          templeId: dto.templeId,
          productId: product.id,
          batchId: dto.batchId ?? null,
          quantity: dto.quantity,
          unitPriceInr: Number((unitPaise / 100).toFixed(2)),
          totalAmountInr: Number((totalPaise / 100).toFixed(2)),
          isFreeReservation: isFree,
          pickupDate: dto.pickupDate,
          pickupWindow: dto.pickupWindow ?? null,
          status: isFree ? 'CONFIRMED' : 'AWAITING_PAYMENT',
          paymentStatus: isFree ? 'NOT_REQUIRED' : 'AWAITING_PAYMENT',
        },
      });

      await tx.templeInventoryMovement.create({
        data: {
          templeId: dto.templeId,
          productId: product.id,
          batchId: dto.batchId ?? null,
          movementType: 'RESERVATION_HOLD',
          quantityDelta: -dto.quantity,
          previousStock: product.availableStock,
          resultingStock: product.availableStock - dto.quantity,
          referenceType: 'PRODUCT_RESERVATION',
          referenceId: reservation.id,
          actorUserId: userId,
          reason: `Reservation ${reservation.reservationReference}`,
        },
      });

      await tx.customerNotification.create({
        data: {
          userId,
          title: `Product Reservation ${reservation.reservationReference}`,
          message: `Your reservation for ${dto.quantity}x ${product.name} (${reservation.status}) is recorded for pickup on ${dto.pickupDate}.`,
          category: 'temple',
        },
      });

      return reservation;
    });
  }

  async listMyReservations(userId: number) {
    return this.prisma.productReservation.findMany({
      where: { userId },
      include: { product: { select: { id: true, name: true, unit: true, isPrasadam: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async cancelMyReservation(userId: number, reservationId: number, reason: string) {
    const res = await this.prisma.productReservation.findUnique({ where: { id: reservationId } });
    if (!res) throw new NotFoundException('Product reservation not found');
    if (res.userId !== userId) throw new ForbiddenException('Not your reservation');
    if (['COLLECTED', 'CANCELLED', 'EXPIRED'].includes(res.status)) {
      throw new ConflictException(`Reservation in ${res.status} cannot be cancelled`);
    }

    return this.prisma.$transaction(async (tx) => {
      const prod = await tx.templeProduct.findUnique({ where: { id: res.productId } });
      await tx.templeProduct.update({
        where: { id: res.productId },
        data: {
          availableStock: { increment: res.quantity },
          reservedStock: { decrement: res.quantity },
        },
      });
      await tx.templeInventoryMovement.create({
        data: {
          templeId: res.templeId,
          productId: res.productId,
          movementType: 'RESERVATION_RELEASE',
          quantityDelta: res.quantity,
          previousStock: prod?.availableStock ?? 0,
          resultingStock: (prod?.availableStock ?? 0) + res.quantity,
          referenceType: 'PRODUCT_RESERVATION',
          referenceId: res.id,
          actorUserId: userId,
          reason: `Cancelled by devotee: ${reason}`,
        },
      });
      return tx.productReservation.update({
        where: { id: reservationId },
        data: { status: 'CANCELLED', cancellationReason: reason },
      });
    });
  }

  async listTempleReservations(templeId: number, status?: string) {
    return this.prisma.productReservation.findMany({
      where: { templeId, ...(status ? { status } : {}) },
      include: { product: { select: { id: true, name: true, unit: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateReservationStatus(
    templeId: number,
    reservationId: number,
    actorUserId: number,
    dto: UpdateReservationStatusDto,
  ) {
    const res = await this.prisma.productReservation.findUnique({ where: { id: reservationId } });
    if (!res || res.templeId !== templeId) {
      throw new NotFoundException('Temple product reservation not found');
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.status === 'COLLECTED' && res.status !== 'COLLECTED') {
        await tx.templeProduct.update({
          where: { id: res.productId },
          data: { reservedStock: { decrement: res.quantity } },
        });
        await tx.templeInventoryMovement.create({
          data: {
            templeId,
            productId: res.productId,
            movementType: 'PICKUP_COMPLETED',
            quantityDelta: 0,
            previousStock: 0,
            resultingStock: 0,
            referenceType: 'PRODUCT_RESERVATION',
            referenceId: res.id,
            actorUserId,
            reason: `Picked up by devotee (${res.reservationReference})`,
          },
        });
      }

      return tx.productReservation.update({
        where: { id: reservationId },
        data: {
          status: dto.status,
          ...(dto.status === 'COLLECTED' ? { collectedAt: new Date() } : {}),
          ...(dto.status === 'CANCELLED' && dto.reason ? { cancellationReason: dto.reason } : {}),
        },
      });
    });
  }
}

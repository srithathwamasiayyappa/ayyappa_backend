import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { TokenService } from '../src/common/security/token.service';
import { PoojaBookingsModule } from '../src/modules/pooja-bookings/pooja-bookings.module';
import { PoojaPaymentsModule } from '../src/modules/pooja-payments/pooja-payments.module';
import { TempleOperationsModule } from '../src/modules/temple-operations/temple-operations.module';
import { createM5PrismaMock } from './m5-prisma-mock';

export function createM6PrismaMock() {
  const { prismaMock, state, enableAllM5Flags } = createM5PrismaMock();
  let nextM6Id = 9000;

  const productCategories: any[] = [
    { id: 1, code: 'PRASADAM', slug: 'prasadam', name: 'Prasadam', displayOrder: 1, isActive: true },
    { id: 2, code: 'POOJA_SAMAGRI', slug: 'pooja-samagri', name: 'Pooja Samagri', displayOrder: 2, isActive: true },
  ];
  const templeProducts: any[] = [];
  const inventoryBatches: any[] = [];
  const inventoryMovements: any[] = [];
  const productReservations: any[] = [];
  const templeEvents: any[] = [];
  const eventRegistrations: any[] = [];
  const staffSchedules: any[] = [];
  const accessPasses: any[] = [];
  const templeReviews: any[] = [];
  const supportTickets: any[] = [];
  const supportTicketMessages: any[] = [];

  const enrichProduct = (p: any) => ({
    ...p,
    category: productCategories.find((c) => c.id === p.categoryId) || null,
    batches: inventoryBatches.filter((b) => b.productId === p.id),
  });

  Object.assign(prismaMock, {
    templeMembership: {
      ...prismaMock.templeMembership,
      count: jest.fn(async ({ where }: any) =>
        state.memberships.filter((m) => {
          if (where?.templeId !== undefined && m.templeId !== where.templeId) return false;
          if (where?.role !== undefined && m.role !== where.role) return false;
          if (where?.status !== undefined && m.status !== where.status) return false;
          if (where?.id?.not !== undefined && m.id === where.id.not) return false;
          return true;
        }).length,
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = state.memberships.findIndex((m) => m.id === where.id);
        state.memberships[idx] = { ...state.memberships[idx], ...data };
        return state.memberships[idx];
      }),
    },
    temple: {
      ...prismaMock.temple,
      count: jest.fn(async ({ where }: any) =>
        state.temples.filter((t) =>
          where?.status?.in ? where.status.in.includes(t.status) : true,
        ).length,
      ),
    },
    productCategory: {
      findMany: jest.fn(async ({ where }: any) =>
        productCategories.filter((c) => where?.isActive === undefined || c.isActive === where.isActive),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        productCategories.find((c) => c.id === where.id) || null,
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        productCategories.find((c) =>
          where?.OR?.some((cond: any) => c.code === cond.code || c.slug === cond.slug),
        ) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        productCategories.push(row);
        return row;
      }),
    },
    templeProduct: {
      findMany: jest.fn(async ({ where }: any) =>
        templeProducts
          .filter((p) => {
            if (where?.templeId !== undefined && p.templeId !== where.templeId) return false;
            if (where?.status !== undefined && p.status !== where.status) return false;
            if (where?.categoryId !== undefined && p.categoryId !== where.categoryId) return false;
            if (where?.isPrasadam !== undefined && p.isPrasadam !== where.isPrasadam) return false;
            if (where?.pricingModel !== undefined && p.pricingModel !== where.pricingModel) return false;
            return true;
          })
          .map(enrichProduct),
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        const p = templeProducts.find((x) => x.id === where.id) || null;
        return p ? enrichProduct(p) : null;
      }),
      count: jest.fn(async () => templeProducts.length),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        templeProducts.push(row);
        return enrichProduct(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = templeProducts.findIndex((x) => x.id === where.id);
        const cur = { ...templeProducts[idx] };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as any)) {
            cur[k] = (cur[k] || 0) + (v as any).increment;
          } else if (v && typeof v === 'object' && 'decrement' in (v as any)) {
            cur[k] = (cur[k] || 0) - (v as any).decrement;
          } else {
            cur[k] = v;
          }
        }
        cur.updatedAt = new Date();
        templeProducts[idx] = cur;
        return enrichProduct(cur);
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (let i = 0; i < templeProducts.length; i++) {
          const p = templeProducts[i];
          if (where.id !== undefined && p.id !== where.id) continue;
          if (where.status !== undefined && p.status !== where.status) continue;
          if (where.availableStock?.gte !== undefined && !(p.availableStock >= where.availableStock.gte)) continue;
          count++;
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && 'increment' in (v as any)) {
              p[k] = (p[k] || 0) + (v as any).increment;
            } else if (v && typeof v === 'object' && 'decrement' in (v as any)) {
              p[k] = (p[k] || 0) - (v as any).decrement;
            } else {
              p[k] = v;
            }
          }
        }
        return { count };
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = templeProducts.findIndex((p) => p.id === where.id);
        if (idx >= 0) templeProducts.splice(idx, 1);
      }),
    },
    templeInventoryBatch: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), ...data };
        inventoryBatches.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = inventoryBatches.findIndex((b) => b.id === where.id);
        const cur = { ...inventoryBatches[idx] };
        if (data.remainingQty?.decrement !== undefined) {
          cur.remainingQty -= data.remainingQty.decrement;
        }
        inventoryBatches[idx] = cur;
        return cur;
      }),
    },
    templeInventoryMovement: {
      findMany: jest.fn(async ({ where }: any) =>
        inventoryMovements.filter((m) => where?.templeId === undefined || m.templeId === where.templeId),
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), ...data };
        inventoryMovements.push(row);
        return row;
      }),
    },
    productReservation: {
      findMany: jest.fn(async ({ where }: any) =>
        productReservations
          .filter(
            (r) =>
              (where?.userId === undefined || r.userId === where.userId) &&
              (where?.templeId === undefined || r.templeId === where.templeId) &&
              (where?.status === undefined || r.status === where.status),
          )
          .map((r) => ({ ...r, product: templeProducts.find((p) => p.id === r.productId) || null })),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        productReservations.find((r) =>
          where.id ? r.id === where.id : r.idempotencyKey === where.idempotencyKey,
        ) || null,
      ),
      count: jest.fn(async ({ where }: any = {}) =>
        productReservations.filter((r) =>
          where?.productId === undefined ? true : r.productId === where.productId,
        ).length,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        productReservations.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = productReservations.findIndex((r) => r.id === where.id);
        productReservations[idx] = { ...productReservations[idx], ...data, updatedAt: new Date() };
        return productReservations[idx];
      }),
    },
    templeEvent: {
      findMany: jest.fn(async ({ where }: any) =>
        templeEvents.filter(
          (e) =>
            (where?.templeId === undefined || e.templeId === where.templeId) &&
            (where?.status === undefined || e.status === where.status),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        templeEvents.find((e) => e.id === where.id) || null,
      ),
      count: jest.fn(async () => templeEvents.length),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = templeEvents.findIndex((e) => e.id === where.id);
        const cur = { ...templeEvents[idx] };
        if (data.reservedAttendees?.increment !== undefined) {
          cur.reservedAttendees += data.reservedAttendees.increment;
        } else if (data.reservedAttendees?.decrement !== undefined) {
          cur.reservedAttendees -= data.reservedAttendees.decrement;
        }
        templeEvents[idx] = cur;
        return cur;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const e of templeEvents) {
          if (where.id !== undefined && e.id !== where.id) continue;
          if (where.status !== undefined && e.status !== where.status) continue;
          if (where.reservedAttendees?.lte !== undefined && !(e.reservedAttendees <= where.reservedAttendees.lte)) continue;
          count++;
          if (data.reservedAttendees?.increment !== undefined) {
            e.reservedAttendees += data.reservedAttendees.increment;
          }
        }
        return { count };
      }),
    },
    templeEventRegistration: {
      findMany: jest.fn(async ({ where }: any) =>
        eventRegistrations
          .filter(
            (r) =>
              (where?.userId === undefined || r.userId === where.userId) &&
              (where?.templeId === undefined || r.templeId === where.templeId) &&
              (where?.eventId === undefined || r.eventId === where.eventId) &&
              (where?.status === undefined || r.status === where.status),
          )
          .map((r) => ({ ...r, event: templeEvents.find((e) => e.id === r.eventId) || null })),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        eventRegistrations.find(
          (r) =>
            (where?.eventId === undefined || r.eventId === where.eventId) &&
            (where?.userId === undefined || r.userId === where.userId) &&
            (where?.status?.in ? where.status.in.includes(r.status) : true),
        ) || null,
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        eventRegistrations.find((r) =>
          where.id ? r.id === where.id : r.idempotencyKey === where.idempotencyKey,
        ) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        eventRegistrations.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = eventRegistrations.findIndex((r) => r.id === where.id);
        eventRegistrations[idx] = { ...eventRegistrations[idx], ...data, updatedAt: new Date() };
        return eventRegistrations[idx];
      }),
    },
    templeStaffSchedule: {
      findMany: jest.fn(async ({ where }: any) =>
        staffSchedules.filter((s) => where?.templeId === undefined || s.templeId === where.templeId),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        staffSchedules.find(
          (s) =>
            (where?.templeId === undefined || s.templeId === where.templeId) &&
            (where?.membershipId === undefined || s.membershipId === where.membershipId) &&
            (where?.startAt?.lt ? new Date(s.startAt) < new Date(where.startAt.lt) : true) &&
            (where?.endAt?.gt ? new Date(s.endAt) > new Date(where.endAt.gt) : true),
        ) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), ...data };
        staffSchedules.push(row);
        return row;
      }),
    },
    templeAccessPass: {
      findMany: jest.fn(async ({ where }: any) =>
        accessPasses.filter(
          (p) =>
            (where?.userId === undefined || p.userId === where.userId) &&
            (where?.templeId === undefined || p.templeId === where.templeId),
        ),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        accessPasses.find(
          (p) =>
            (where?.passCode === undefined || p.passCode === where.passCode) &&
            (where?.tokenHash === undefined || p.tokenHash === where.tokenHash),
        ) || null,
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where?.resourceType_resourceId) {
          return (
            accessPasses.find(
              (p) =>
                p.resourceType === where.resourceType_resourceId.resourceType &&
                p.resourceId === where.resourceType_resourceId.resourceId,
            ) || null
          );
        }
        return accessPasses.find((p) => p.id === where.id) || null;
      }),
      count: jest.fn(async ({ where }: any) =>
        accessPasses.filter((p) => where?.status === undefined || p.status === where.status).length,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), ...data };
        accessPasses.push(row);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const p of accessPasses) {
          if (where.id !== undefined && p.id !== where.id) continue;
          if (where.status !== undefined && p.status !== where.status) continue;
          count++;
          Object.assign(p, data);
        }
        return { count };
      }),
    },
    templeReview: {
      findMany: jest.fn(async ({ where }: any) =>
        templeReviews.filter(
          (r) =>
            (where?.templeId === undefined || r.templeId === where.templeId) &&
            (where?.status === undefined || r.status === where.status),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        templeReviews.find((r) => r.id === where.id) || null,
      ),
      count: jest.fn(async () => templeReviews.length),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, reportCount: 0, createdAt: new Date(), updatedAt: new Date(), ...data };
        templeReviews.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = templeReviews.findIndex((r) => r.id === where.id);
        const cur = { ...templeReviews[idx] };
        if (data.reportCount?.increment !== undefined) {
          cur.reportCount += data.reportCount.increment;
        } else {
          Object.assign(cur, data);
        }
        templeReviews[idx] = cur;
        return cur;
      }),
    },
    supportTicket: {
      findMany: jest.fn(async ({ where }: any) =>
        supportTickets.filter(
          (t) =>
            (where?.userId === undefined || t.userId === where.userId) &&
            (where?.templeId === undefined || t.templeId === where.templeId),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        supportTickets.find((t) => t.id === where.id) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        supportTickets.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = supportTickets.findIndex((t) => t.id === where.id);
        supportTickets[idx] = { ...supportTickets[idx], ...data, updatedAt: new Date() };
        return supportTickets[idx];
      }),
    },
    supportTicketMessage: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM6Id, createdAt: new Date(), ...data };
        supportTicketMessages.push(row);
        return row;
      }),
    },
  });

  return {
    prismaMock,
    enableAllM5Flags,
    state: {
      ...state,
      productCategories,
      templeProducts,
      inventoryBatches,
      inventoryMovements,
      productReservations,
      templeEvents,
      eventRegistrations,
      staffSchedules,
      accessPasses,
      templeReviews,
      supportTickets,
      supportTicketMessages,
    },
  };
}

export async function createM6TestApp() {
  const { prismaMock, state, enableAllM5Flags } = createM6PrismaMock();
  enableAllM5Flags();

  const moduleRef = await Test.createTestingModule({
    imports: [
      PrismaModule,
      SecurityModule,
      PoojaBookingsModule,
      PoojaPaymentsModule,
      TempleOperationsModule,
    ],
  })
    .overrideProvider(PrismaService)
    .useValue(prismaMock)
    .compile();

  const app: INestApplication = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();

  const tokenService = moduleRef.get(TokenService);
  const tokens = {
    devotee1: (await tokenService.issueUserSession(10, ['DEVOTEE'])).accessToken,
    devotee2: (await tokenService.issueUserSession(11, ['DEVOTEE'])).accessToken,
    dk1: (await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA'])).accessToken,
    dk2: (await tokenService.issueUserSession(21, ['DEVOTEE', 'DHARMA_KARTHA'])).accessToken,
    priest1: (await tokenService.issueUserSession(22, ['DEVOTEE', 'DHARMA_KARTHA'])).accessToken,
    editor1: (await tokenService.issueUserSession(23, ['DEVOTEE', 'DHARMA_KARTHA'])).accessToken,
    viewer1: (await tokenService.issueUserSession(24, ['DEVOTEE', 'DHARMA_KARTHA'])).accessToken,
    admin: (await tokenService.issueAdminSession(1, 'SUPER_ADMIN')).accessToken,
  };

  return { app, prismaMock, state, tokens };
}

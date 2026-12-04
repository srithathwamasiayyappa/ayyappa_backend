import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { decodeAndValidateBase64Image } from '../../common/security/upload-validator';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  AddTempleStaffDto,
  CreateAnnouncementDto,
  CreateFaqDto,
  UpdateAnnouncementDto,
  UpdateFacilitiesAndVisitorInfoDto,
  UpdateFaqDto,
  UpdateTempleStaffRoleDto,
} from './dto/dharma-kartha.dto';

@Injectable()
export class DharmaKarthaM2Service {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureActiveDkStatus(userId: number): Promise<void> {
    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
      select: { isDeleted: true, isSuspended: true, dharmaKarthaStatus: true },
    });
    if (!user || user.isDeleted || user.isSuspended) {
      throw new ForbiddenException('Account is inactive or suspended.');
    }
    if (user.dharmaKarthaStatus === 'REJECTED' || user.dharmaKarthaStatus === 'SUSPENDED') {
      throw new ForbiddenException('Dharma Kartha privileges are restricted.');
    }
  }

  private async resolveTempleBySlugOrId(slugOrId: string) {
    const asInt = Number(slugOrId);
    if (!isNaN(asInt) && Number.isInteger(asInt) && asInt > 0) {
      return this.prisma.temple.findUnique({ where: { id: asInt } });
    }
    return this.prisma.temple.findUnique({
      where: { slug: decodeURIComponent(slugOrId).trim() },
    });
  }

  // =========================================================
  // TEMPLE ANNOUNCEMENTS
  // =========================================================

  async getAnnouncements(templeId: number) {
    const items = await this.prisma.templeAnnouncement.findMany({
      where: { templeId },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
    });
    return { success: true, announcements: items };
  }

  async createAnnouncement(userId: number, templeId: number, dto: CreateAnnouncementDto) {
    await this.ensureActiveDkStatus(userId);
    const created = await this.prisma.templeAnnouncement.create({
      data: {
        templeId,
        title: dto.title.trim(),
        content: dto.content.trim(),
        priority: dto.priority || 'NORMAL',
        isPinned: Boolean(dto.isPinned),
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        status: dto.status || 'PUBLISHED',
      },
    });
    return { success: true, announcement: created };
  }

  async updateAnnouncement(
    userId: number,
    templeId: number,
    announcementId: number,
    dto: UpdateAnnouncementDto,
  ) {
    await this.ensureActiveDkStatus(userId);
    const existing = await this.prisma.templeAnnouncement.findFirst({
      where: { id: announcementId, templeId },
    });
    if (!existing) {
      throw new NotFoundException('Announcement not found for this temple.');
    }
    const updated = await this.prisma.templeAnnouncement.update({
      where: { id: announcementId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.content !== undefined ? { content: dto.content.trim() } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.isPinned !== undefined ? { isPinned: dto.isPinned } : {}),
        ...(dto.startsAt !== undefined ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null } : {}),
        ...(dto.endsAt !== undefined ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
    });
    return { success: true, announcement: updated };
  }

  async deleteAnnouncement(userId: number, templeId: number, announcementId: number) {
    await this.ensureActiveDkStatus(userId);
    const existing = await this.prisma.templeAnnouncement.findFirst({
      where: { id: announcementId, templeId },
    });
    if (!existing) {
      throw new NotFoundException('Announcement not found for this temple.');
    }
    await this.prisma.templeAnnouncement.delete({ where: { id: announcementId } });
    return { success: true, message: 'Announcement deleted.' };
  }

  async getPublicAnnouncements(slugOrId: string) {
    const temple = await this.resolveTempleBySlugOrId(slugOrId);
    if (!temple || temple.status !== 'PUBLISHED') {
      return { success: true, announcements: [] };
    }
    const now = new Date();
    const items = await this.prisma.templeAnnouncement.findMany({
      where: {
        templeId: temple.id,
        status: 'PUBLISHED',
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
    });
    return { success: true, announcements: items };
  }

  // =========================================================
  // TEMPLE FAQs
  // =========================================================

  async getFaqs(templeId: number) {
    const items = await this.prisma.templeFaq.findMany({
      where: { templeId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return { success: true, faqs: items };
  }

  async createFaq(userId: number, templeId: number, dto: CreateFaqDto) {
    await this.ensureActiveDkStatus(userId);
    const created = await this.prisma.templeFaq.create({
      data: {
        templeId,
        question: dto.question.trim(),
        answer: dto.answer.trim(),
        category: dto.category || 'GENERAL',
        sortOrder: dto.sortOrder ?? 0,
        isPublished: dto.isPublished ?? true,
      },
    });
    return { success: true, faq: created };
  }

  async updateFaq(userId: number, templeId: number, faqId: number, dto: UpdateFaqDto) {
    await this.ensureActiveDkStatus(userId);
    const existing = await this.prisma.templeFaq.findFirst({
      where: { id: faqId, templeId },
    });
    if (!existing) {
      throw new NotFoundException('FAQ not found for this temple.');
    }
    const updated = await this.prisma.templeFaq.update({
      where: { id: faqId },
      data: {
        ...(dto.question !== undefined ? { question: dto.question.trim() } : {}),
        ...(dto.answer !== undefined ? { answer: dto.answer.trim() } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isPublished !== undefined ? { isPublished: dto.isPublished } : {}),
      },
    });
    return { success: true, faq: updated };
  }

  async deleteFaq(userId: number, templeId: number, faqId: number) {
    await this.ensureActiveDkStatus(userId);
    const existing = await this.prisma.templeFaq.findFirst({
      where: { id: faqId, templeId },
    });
    if (!existing) {
      throw new NotFoundException('FAQ not found for this temple.');
    }
    await this.prisma.templeFaq.delete({ where: { id: faqId } });
    return { success: true, message: 'FAQ deleted.' };
  }

  async getPublicFaqs(slugOrId: string) {
    const temple = await this.resolveTempleBySlugOrId(slugOrId);
    if (!temple || temple.status !== 'PUBLISHED') {
      return { success: true, faqs: [] };
    }
    const items = await this.prisma.templeFaq.findMany({
      where: { templeId: temple.id, isPublished: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return { success: true, faqs: items };
  }

  // =========================================================
  // TEMPLE FACILITIES & VISITOR INFORMATION
  // =========================================================

  async getFacilitiesAndVisitorInfo(templeId: number) {
    const temple = await this.prisma.temple.findUnique({
      where: { id: templeId },
      select: { id: true, facilitiesJson: true, visitorInfoJson: true },
    });
    if (!temple) {
      throw new NotFoundException('Temple not found.');
    }
    let facilities: string[] = [];
    let visitorInfo: Record<string, any> = {};
    try {
      if (temple.facilitiesJson) facilities = JSON.parse(temple.facilitiesJson);
    } catch {}
    try {
      if (temple.visitorInfoJson) visitorInfo = JSON.parse(temple.visitorInfoJson);
    } catch {}
    return { success: true, facilities, visitorInfo };
  }

  async updateFacilitiesAndVisitorInfo(
    userId: number,
    templeId: number,
    dto: UpdateFacilitiesAndVisitorInfoDto,
  ) {
    await this.ensureActiveDkStatus(userId);
    const updated = await this.prisma.temple.update({
      where: { id: templeId },
      data: {
        ...(dto.facilities !== undefined
          ? { facilitiesJson: JSON.stringify(dto.facilities) }
          : {}),
        ...(dto.visitorInfo !== undefined
          ? { visitorInfoJson: JSON.stringify(dto.visitorInfo) }
          : {}),
      },
      select: { id: true, facilitiesJson: true, visitorInfoJson: true },
    });
    return {
      success: true,
      facilities: updated.facilitiesJson ? JSON.parse(updated.facilitiesJson) : [],
      visitorInfo: updated.visitorInfoJson ? JSON.parse(updated.visitorInfoJson) : {},
    };
  }

  // =========================================================
  // TEMPLE STAFF PERMISSIONS (TempleMembership)
  // =========================================================

  async listTempleStaff(templeId: number) {
    const members = await this.prisma.templeMembership.findMany({
      where: { templeId },
      include: {
        user: {
          select: { id: true, fullName: true, phoneNumber: true, email: true },
        },
      },
      orderBy: { id: 'asc' },
    });
    return { success: true, staff: members };
  }

  async addTempleStaff(userId: number, templeId: number, dto: AddTempleStaffDto) {
    await this.ensureActiveDkStatus(userId);
    if (!dto.phoneNumber && !dto.email) {
      throw new BadRequestException('Either phoneNumber or email is required.');
    }

    const cleanPhone = dto.phoneNumber
      ? dto.phoneNumber.trim().replace(/[^0-9]/g, '').slice(-10)
      : undefined;
    const cleanEmail = dto.email ? dto.email.trim().toLowerCase() : undefined;

    const targetUser = await this.prisma.appUser.findFirst({
      where: {
        OR: [
          ...(cleanPhone
            ? [
                { phoneNumber: cleanPhone },
                { phoneNumber: `+91${cleanPhone}` },
                { phoneNumber: `91${cleanPhone}` },
              ]
            : []),
          ...(cleanEmail ? [{ email: cleanEmail }] : []),
        ],
      },
    });

    if (!targetUser || targetUser.isDeleted || targetUser.isSuspended) {
      throw new NotFoundException('No active user account found with that phone or email.');
    }

    const membership = await this.prisma.templeMembership.upsert({
      where: {
        userId_templeId: { userId: targetUser.id, templeId },
      },
      update: {
        role: dto.role,
        status: 'APPROVED',
        approvedBy: `USER:${userId}`,
        approvedAt: new Date(),
        revokedAt: null,
      },
      create: {
        userId: targetUser.id,
        templeId,
        role: dto.role,
        status: 'APPROVED',
        approvedBy: `USER:${userId}`,
        approvedAt: new Date(),
      },
    });

    // Ensure staff user holds DHARMA_KARTHA role so they can access DK endpoints
    const dkRole = await this.prisma.role.findUnique({ where: { code: 'DHARMA_KARTHA' } });
    if (dkRole) {
      await this.prisma.userRole.upsert({
        where: { userId_roleId: { userId: targetUser.id, roleId: dkRole.id } },
        update: {},
        create: { userId: targetUser.id, roleId: dkRole.id },
      });
    }

    return { success: true, membership };
  }

  async updateTempleStaffRole(
    userId: number,
    templeId: number,
    membershipId: number,
    dto: UpdateTempleStaffRoleDto,
  ) {
    await this.ensureActiveDkStatus(userId);
    const actor = await this.prisma.templeMembership.findUnique({
      where: { userId_templeId: { userId, templeId } },
    });
    if (dto.role === 'OWNER' && actor?.role !== 'OWNER') {
      throw new ForbiddenException('Only an active OWNER can grant OWNER role.');
    }

    const existing = await this.prisma.templeMembership.findFirst({
      where: { id: membershipId, templeId },
    });
    if (!existing) {
      throw new NotFoundException('Staff membership not found for this temple.');
    }
    if (existing.role === 'OWNER' && (dto.role !== 'OWNER' || dto.status === 'REVOKED')) {
      const ownerCount = await this.prisma.templeMembership.count({
        where: { templeId, role: 'OWNER', status: 'APPROVED' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException(
          'Cannot demote or revoke the last active OWNER without an ownership transfer.',
        );
      }
    }

    const updated = await this.prisma.templeMembership.update({
      where: { id: membershipId },
      data: {
        role: dto.role,
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.status === 'REVOKED' ? { revokedAt: new Date() } : {}),
      },
    });
    return { success: true, membership: updated };
  }

  async revokeTempleStaff(userId: number, templeId: number, membershipId: number) {
    await this.ensureActiveDkStatus(userId);
    const existing = await this.prisma.templeMembership.findFirst({
      where: { id: membershipId, templeId },
    });
    if (!existing) {
      throw new NotFoundException('Staff membership not found for this temple.');
    }
    if (existing.role === 'OWNER') {
      const ownerCount = await this.prisma.templeMembership.count({
        where: { templeId, role: 'OWNER', status: 'APPROVED' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException('Cannot revoke the last active temple OWNER.');
      }
    }
    if (existing.userId === userId) {
      throw new BadRequestException('Cannot revoke your own temple ownership.');
    }
    const revoked = await this.prisma.templeMembership.update({
      where: { id: membershipId },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    return { success: true, membership: revoked };
  }

  // =========================================================
  // PUBLIC FULL TEMPLE PROFILE (Synchronized Mobile + Website)
  // =========================================================

  async getPublicFullTempleProfile(slugOrId: string) {
    const temple = await this.resolveTempleBySlugOrId(slugOrId);
    if (!temple || temple.status !== 'PUBLISHED') {
      throw new NotFoundException('Published temple not found.');
    }

    const [timings, announcements, faqs, festivals, events, gallery] = await Promise.all([
      this.prisma.templeTiming.findMany({
        where: { templeId: temple.id, isActive: true },
        orderBy: [{ isSpecialHours: 'asc' }, { sortOrder: 'asc' }],
      }),
      this.prisma.templeAnnouncement.findMany({
        where: { templeId: temple.id, status: 'PUBLISHED' },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.templeFaq.findMany({
        where: { templeId: temple.id, isPublished: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.templeFestival.findMany({
        where: { templeId: temple.id, status: 'PUBLISHED' },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.templeEvent.findMany({
        where: { templeId: temple.id, status: 'PUBLISHED' },
        orderBy: { startDate: 'asc' },
      }),
      this.prisma.templeMedia.findMany({
        where: { templeId: temple.id, isApproved: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);

    let facilities: string[] = [];
    let visitorInfo: Record<string, any> = {};
    try {
      if (temple.facilitiesJson) facilities = JSON.parse(temple.facilitiesJson);
    } catch {}
    try {
      if (temple.visitorInfoJson) visitorInfo = JSON.parse(temple.visitorInfoJson);
    } catch {}

    return {
      success: true,
      temple: {
        ...temple,
        facilities,
        visitorInfo,
        timings: timings.filter((t) => !t.isSpecialHours),
        specialHours: timings.filter((t) => t.isSpecialHours),
        announcements,
        faqs,
        festivals,
        events,
        gallery,
      },
    };
  }

  // =========================================================
  // M2 GAP CLOSURE: PRIVATE VERIFICATION DOCUMENTS & RESUBMIT
  // =========================================================

  async uploadVerificationDocument(
    userId: number,
    templeId: number,
    body: { docType?: string; fileName?: string; base64Data: string },
  ) {
    await this.ensureActiveDkStatus(userId);
    if (!body?.base64Data) {
      throw new BadRequestException('Document payload is required.');
    }

    const rawBase64 = body.base64Data.replace(/^data:[^;]+;base64,/, '').trim();
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
      throw new BadRequestException('Document must be between 1 byte and 10MB.');
    }

    // Allow PDF (%PDF-) or validated JPEG/PNG/WebP image signature
    let ext = 'pdf';
    let mime = 'application/pdf';
    const isPdf = buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
    if (!isPdf) {
      const { image } = decodeAndValidateBase64Image(body.base64Data, 10 * 1024 * 1024);
      ext = image.ext;
      mime = image.mime;
    }

    // Store outside public /uploads so documents are NEVER publicly served
    const privateDir = path.join(process.cwd(), 'apps', 'api', 'private_uploads', 'verification_docs');
    if (!fs.existsSync(privateDir)) {
      fs.mkdirSync(privateDir, { recursive: true });
    }
    const safeName = `doc_${templeId}_${crypto.randomUUID()}.${ext}`;
    const storagePath = path.join(privateDir, safeName);
    fs.writeFileSync(storagePath, buffer);

    const doc = await this.prisma.templeVerificationDocument.create({
      data: {
        templeId,
        uploadedById: userId,
        docType: (body.docType || 'AUTHORIZATION_LETTER').toUpperCase().slice(0, 60),
        fileName: (body.fileName || safeName).slice(0, 255),
        storagePath,
        mimeType: mime,
        status: 'PENDING',
      },
    });
    return { success: true, document: { id: doc.id, docType: doc.docType, fileName: doc.fileName, status: doc.status, createdAt: doc.createdAt } };
  }

  async listVerificationDocuments(templeId: number) {
    const docs = await this.prisma.templeVerificationDocument.findMany({
      where: { templeId },
      select: {
        id: true,
        docType: true,
        fileName: true,
        mimeType: true,
        status: true,
        reviewNotes: true,
        reviewedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return { success: true, documents: docs };
  }

  async resubmitTempleForVerification(userId: number, templeId: number, notes?: string) {
    await this.ensureActiveDkStatus(userId);
    const updated = await this.prisma.temple.update({
      where: { id: templeId },
      data: {
        status: 'PENDING_APPROVAL',
        isVerified: false,
        ...(notes ? { verificationNotes: notes.trim().slice(0, 500) } : {}),
      },
      select: { id: true, name: true, status: true, isVerified: true },
    });
    return { success: true, temple: updated };
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import PDFDocument = require('pdfkit');
import { PrismaService } from '../../database/prisma.service';
import { PoojaFeatureFlagsService } from '../pooja-bookings/pooja-feature-flags.service';
import {
  CreateSupportTicketDto,
  CreateTempleReviewDto,
  ModerateReviewDto,
  ReplySupportTicketDto,
} from './dto/temple-operations.dto';

export function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  // Prevent CSV formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}

export type TempleReportType =
  | 'bookings'
  | 'payments'
  | 'refunds'
  | 'inventory'
  | 'low_stock'
  | 'events'
  | 'staff'
  | 'support';

function escapePdfText(input: string): string {
  return String(input ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .slice(0, 105);
}

export function buildSimplePdfBuffer(title: string, lines: string[]): Buffer {
  const safeLines = lines.length > 0 ? lines : ['No records found for selected criteria.'];
  const linesPerPage = 42;
  const pageChunks: string[][] = [];
  for (let i = 0; i < safeLines.length; i += linesPerPage) {
    pageChunks.push(safeLines.slice(i, i + linesPerPage));
  }

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold
  const pageObjIds: number[] = [];
  let nextId = 5;

  const pageEntries = pageChunks.map((chunk, idx) => {
    const pageId = nextId++;
    const contentId = nextId++;
    pageObjIds.push(pageId);

    const streamOps: string[] = [
      'BT',
      '/F2 13 Tf',
      '40 755 Td',
      `(${escapePdfText(title)} - Page ${idx + 1}/${pageChunks.length}) Tj`,
      'ET',
      'BT',
      '/F1 9 Tf',
      '40 732 Td',
      '15 TL',
    ];
    for (const line of chunk) {
      streamOps.push(`(${escapePdfText(line)}) Tj T*`);
    }
    streamOps.push('ET');
    const streamData = streamOps.join('\n');
    return { pageId, contentId, streamData };
  });

  objects[1] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`;
  objects[3] = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
  objects[4] = '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n';

  for (const entry of pageEntries) {
    objects[entry.pageId] =
      `${entry.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${entry.contentId} 0 R >>\nendobj\n`;
    const byteLen = Buffer.byteLength(entry.streamData, 'utf8');
    objects[entry.contentId] =
      `${entry.contentId} 0 obj\n<< /Length ${byteLen} >>\nstream\n${entry.streamData}\nendstream\nendobj\n`;
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let id = 1; id < nextId; id++) {
    offsets[id] = Buffer.byteLength(pdf, 'utf8');
    pdf += objects[id];
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${nextId}\n`;
  pdf += '0000000000 65535 f \n';
  for (let id = 1; id < nextId; id++) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export interface UnicodePdfReportOptions {
  title: string;
  subtitle?: string;
  dateRangeLabel?: string;
  columns: string[];
  rows: string[][];
  summary?: Record<string, string | number>;
}

type ScriptFontKey = 'latin' | 'te' | 'hi' | 'ta' | 'kn';

function detectCharScript(code: number): ScriptFontKey {
  if (code >= 0x0c00 && code <= 0x0c7f) return 'te';
  if (code >= 0x0900 && code <= 0x097f) return 'hi';
  if (code >= 0x0b80 && code <= 0x0bff) return 'ta';
  if (code >= 0x0c80 && code <= 0x0cff) return 'kn';
  return 'latin';
}

function segmentByScript(input: string): { text: string; font: ScriptFontKey }[] {
  const str = String(input ?? '');
  if (!str) return [{ text: '', font: 'latin' }];
  const segs: { text: string; font: ScriptFontKey }[] = [];
  let curFont: ScriptFontKey = detectCharScript(str.codePointAt(0) || 0);
  let curText = '';
  for (const ch of str) {
    const cp = ch.codePointAt(0) || 0;
    const isNeutral = cp <= 0x20 || ch === '|' || ch === ':' || ch === '-';
    const nextFont = isNeutral ? curFont : detectCharScript(cp);
    if (nextFont !== curFont && curText.length > 0) {
      segs.push({ text: curText, font: curFont });
      curText = ch;
      curFont = nextFont;
    } else {
      curText += ch;
    }
  }
  if (curText.length > 0) segs.push({ text: curText, font: curFont });
  return segs;
}

function resolveFontPaths(): Record<ScriptFontKey, string | null> {
  const candidates = [
    path.resolve(__dirname, '../../../assets/fonts'),
    path.resolve(__dirname, '../../../../assets/fonts'),
    path.resolve(process.cwd(), 'apps/api/assets/fonts'),
    path.resolve(process.cwd(), 'assets/fonts'),
  ];
  const baseDir = candidates.find((d) => fs.existsSync(path.join(d, 'NotoSans-Regular.ttf'))) || '';
  const pick = (name: string) => {
    const p = baseDir ? path.join(baseDir, name) : '';
    return p && fs.existsSync(p) ? p : null;
  };
  return {
    latin: pick('NotoSans-Regular.ttf'),
    te: pick('NotoSansTelugu-Regular.ttf'),
    hi: pick('NotoSansDevanagari-Regular.ttf'),
    ta: pick('NotoSansTamil-Regular.ttf'),
    kn: pick('NotoSansKannada-Regular.ttf'),
  };
}

export async function buildUnicodeReportPdfBuffer(
  opts: UnicodePdfReportOptions,
): Promise<Buffer> {
  const fontPaths = resolveFontPaths();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fontName = (k: ScriptFontKey): string => {
      if (fontPaths[k]) return `noto_${k}`;
      if (fontPaths.latin) return 'noto_latin';
      return 'Helvetica';
    };

    for (const [k, p] of Object.entries(fontPaths)) {
      if (p) doc.registerFont(`noto_${k}`, p);
    }

    const pageWidth = doc.page.width - 72;
    const drawTextMixed = (text: string, x: number, y: number, width: number, fontSize: number, color = '#112620') => {
      const segs = segmentByScript(text);
      doc.fillColor(color).fontSize(fontSize);
      if (segs.length === 1) {
        doc.font(fontName(segs[0].font)).text(segs[0].text, x, y, { width, lineBreak: true });
        return doc.y;
      }
      doc.x = x;
      doc.y = y;
      segs.forEach((seg, idx) => {
        doc.font(fontName(seg.font)).text(seg.text, {
          width,
          continued: idx < segs.length - 1,
        });
      });
      return doc.y;
    };

    const drawHeader = () => {
      doc.rect(36, 32, pageWidth, 44).fill('#112620');
      drawTextMixed('SARANAM AYYAPPA — TEMPLE OPERATIONS REPORT', 46, 40, pageWidth - 20, 11, '#F5E4B8');
      drawTextMixed(opts.title, 46, 55, pageWidth - 20, 9, '#FFFDF7');
      doc.y = 84;
      if (opts.subtitle) {
        drawTextMixed(opts.subtitle, 36, doc.y, pageWidth, 8.5, '#3F4F48');
      }
      if (opts.dateRangeLabel) {
        drawTextMixed(opts.dateRangeLabel, 36, doc.y + 2, pageWidth, 8, '#4B5B54');
      }
      drawTextMixed(`Generated: ${new Date().toISOString()}`, 36, doc.y + 2, pageWidth, 8, '#6B7280');
      doc.y += 8;
    };

    const colCount = Math.max(1, opts.columns.length);
    const colW = pageWidth / colCount;

    const drawTableHeader = () => {
      const y = doc.y;
      doc.rect(36, y, pageWidth, 20).fill('#EFE6D2');
      let maxY = y + 20;
      opts.columns.forEach((col, i) => {
        const endY = drawTextMixed(col, 38 + i * colW, y + 5, colW - 4, 8, '#112620');
        if (endY > maxY) maxY = endY + 4;
      });
      doc.y = maxY;
    };

    drawHeader();
    drawTableHeader();

    const safeRows = opts.rows.length > 0 ? opts.rows : [['No records found for selected criteria.']];
    safeRows.forEach((row, rIdx) => {
      if (doc.y > doc.page.height - 90) {
        doc.addPage();
        drawHeader();
        drawTableHeader();
      }
      const rowY = doc.y;
      if (rIdx % 2 === 1) {
        doc.rect(36, rowY, pageWidth, 18).fill('#FAF6EC');
      }
      let maxY = rowY + 18;
      if (row.length === 1 && colCount > 1) {
        const endY = drawTextMixed(row[0], 38, rowY + 4, pageWidth - 4, 8, '#1F2937');
        if (endY > maxY) maxY = endY + 4;
      } else {
        row.forEach((cell, i) => {
          const endY = drawTextMixed(String(cell ?? ''), 38 + i * colW, rowY + 4, colW - 4, 8, '#1F2937');
          if (endY > maxY) maxY = endY + 4;
        });
      }
      doc.y = maxY + 2;
    });

    if (opts.summary && Object.keys(opts.summary).length > 0) {
      if (doc.y > doc.page.height - 80) doc.addPage();
      doc.y += 8;
      const summaryLine = Object.entries(opts.summary)
        .map(([k, v]) => `${k}: ${v}`)
        .join('  |  ');
      drawTextMixed(`Totals / Summary — ${summaryLine}`, 36, doc.y, pageWidth, 8.5, '#112620');
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .font(fontName('latin'))
        .fontSize(8)
        .fillColor('#6B7280')
        .text(`Page ${i + 1} of ${range.count}`, 36, doc.page.height - 28, {
          width: pageWidth,
          align: 'right',
          lineBreak: false,
        });
    }

    doc.end();
  });
}

@Injectable()
export class ReviewsSupportReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly featureFlags: PoojaFeatureFlagsService,
  ) {}

  // ============================================================================
  // 1. DEVOTEE TEMPLE VISIT HISTORY (ACTUAL COMPLETED / CHECKED-IN ONLY)
  // ============================================================================

  async getMyVisitHistory(userId: number) {
    const [completedBookings, attendedEvents, collectedProducts] = await Promise.all([
      this.prisma.poojaBooking.findMany({
        where: { userId, status: 'COMPLETED' },
        select: {
          id: true,
          bookingReference: true,
          templeId: true,
          serviceNameSnapshot: true,
          bookingDate: true,
        },
      }),
      this.prisma.templeEventRegistration.findMany({
        where: { userId, status: 'CHECKED_IN' },
        select: {
          id: true,
          registrationReference: true,
          templeId: true,
          checkedInAt: true,
        },
      }),
      this.prisma.productReservation.findMany({
        where: { userId, status: 'COLLECTED' },
        select: {
          id: true,
          reservationReference: true,
          templeId: true,
          collectedAt: true,
        },
      }),
    ]);

    return {
      completedPoojaVisits: completedBookings,
      attendedEvents,
      collectedProducts,
    };
  }

  // ============================================================================
  // 2. REVIEWS & FEEDBACK (MODERATED, VERIFIED INTERACTION LABELING)
  // ============================================================================

  async createReview(userId: number, dto: CreateTempleReviewDto) {
    const temple = await this.prisma.temple.findUnique({ where: { id: dto.templeId } });
    if (!temple) throw new NotFoundException('Temple not found');

    let isVerifiedInteraction = false;
    if (dto.resourceType === 'POOJA_BOOKING' && dto.resourceId) {
      const bk = await this.prisma.poojaBooking.findUnique({ where: { id: dto.resourceId } });
      if (bk && bk.userId === userId && bk.templeId === dto.templeId && bk.status === 'COMPLETED') {
        isVerifiedInteraction = true;
      }
    } else if (dto.resourceType === 'PRODUCT_RESERVATION' && dto.resourceId) {
      const pr = await this.prisma.productReservation.findUnique({ where: { id: dto.resourceId } });
      if (pr && pr.userId === userId && pr.templeId === dto.templeId && pr.status === 'COLLECTED') {
        isVerifiedInteraction = true;
      }
    } else if (dto.resourceType === 'EVENT_REGISTRATION' && dto.resourceId) {
      const er = await this.prisma.templeEventRegistration.findUnique({
        where: { id: dto.resourceId },
      });
      if (er && er.userId === userId && er.templeId === dto.templeId && er.status === 'CHECKED_IN') {
        isVerifiedInteraction = true;
      }
    }

    return this.prisma.templeReview.create({
      data: {
        templeId: dto.templeId,
        userId,
        resourceType: dto.resourceType || 'TEMPLE',
        resourceId: dto.resourceId ?? null,
        isVerifiedInteraction,
        rating: dto.rating,
        comment: dto.comment.trim(),
        status: 'PENDING', // Always awaits moderation before publishing
      },
    });
  }

  async listPublicTempleReviews(templeId: number) {
    const flags = await this.featureFlags.getFlags();
    if (!flags.public_reviews_enabled) {
      throw new ForbiddenException('Public temple reviews are currently disabled');
    }

    return this.prisma.templeReview.findMany({
      where: { templeId, status: 'PUBLISHED' },
      orderBy: { createdAt: 'desc' },
    });
  }

  async reportReview(reviewId: number) {
    const rev = await this.prisma.templeReview.findUnique({ where: { id: reviewId } });
    if (!rev) throw new NotFoundException('Review not found');

    return this.prisma.templeReview.update({
      where: { id: reviewId },
      data: { reportCount: { increment: 1 } },
    });
  }

  async adminModerateReview(reviewId: number, adminId: number, dto: ModerateReviewDto) {
    const rev = await this.prisma.templeReview.findUnique({ where: { id: reviewId } });
    if (!rev) throw new NotFoundException('Review not found');

    return this.prisma.templeReview.update({
      where: { id: reviewId },
      data: {
        status: dto.status,
        moderatedByAdminId: adminId,
        moderationReason: dto.reason,
      },
    });
  }

  // ============================================================================
  // 3. SUPPORT TICKETS (DEVOTEE, TEMPLE, ADMIN ISOLATED)
  // ============================================================================

  async createSupportTicket(userId: number, dto: CreateSupportTicketDto) {
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    const ticket = await this.prisma.supportTicket.create({
      data: {
        ticketNumber: `SA-TKT-${Date.now()}-${userId}`,
        userId,
        templeId: dto.templeId ?? null,
        resourceType: dto.resourceType ?? null,
        resourceId: dto.resourceId ?? null,
        userName: user?.fullName || 'Devotee',
        userEmail: user?.email ?? null,
        userPhone: user?.phoneNumber ?? null,
        userRole: 'DEVOTEE',
        subject: dto.subject.trim(),
        category: dto.category || 'GENERAL',
        priority: dto.priority || 'MEDIUM',
        message: dto.message.trim(),
        status: 'OPEN',
      },
    });

    await this.prisma.supportTicketMessage.create({
      data: {
        ticketId: ticket.id,
        senderUserId: userId,
        senderRole: 'DEVOTEE',
        message: dto.message.trim(),
      },
    });

    return ticket;
  }

  async listMyTickets(userId: number) {
    return this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async replyToTicketAsDevotee(userId: number, ticketId: number, dto: ReplySupportTicketDto) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Support ticket not found');
    if (ticket.userId !== userId) throw new ForbiddenException('Not your support ticket');

    const msg = await this.prisma.supportTicketMessage.create({
      data: {
        ticketId,
        senderUserId: userId,
        senderRole: 'DEVOTEE',
        message: dto.message.trim(),
      },
    });
    return msg;
  }

  async listTempleTickets(templeId: number) {
    return this.prisma.supportTicket.findMany({
      where: { templeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async replyToTempleTicket(
    templeId: number,
    ticketId: number,
    staffUserId: number,
    dto: ReplySupportTicketDto,
  ) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket || ticket.templeId !== templeId) {
      throw new NotFoundException('Temple support ticket not found');
    }

    const msg = await this.prisma.supportTicketMessage.create({
      data: {
        ticketId,
        senderUserId: staffUserId,
        senderRole: 'DHARMA_KARTHA',
        message: dto.message.trim(),
      },
    });

    if (dto.status) {
      await this.prisma.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: dto.status,
          ...(dto.status === 'RESOLVED' ? { resolvedAt: new Date() } : {}),
        },
      });
    }

    return msg;
  }

  // ============================================================================
  // 4. TEMPLE & PLATFORM REPORTS + SAFE CSV EXPORT
  // ============================================================================

  async getTempleOperationsReport(templeId: number, fromDate?: string, toDate?: string) {
    if (fromDate && toDate && new Date(toDate) < new Date(fromDate)) {
      throw new BadRequestException('toDate must be on or after fromDate');
    }

    const [bookings, payments, refunds, products, reservations, events, passes] = await Promise.all([
      this.prisma.poojaBooking.findMany({ where: { templeId } }),
      this.prisma.poojaBookingPayment.findMany({ where: { templeId } }),
      this.prisma.bookingRefund.findMany({ where: { templeId } }),
      this.prisma.templeProduct.findMany({ where: { templeId } }),
      this.prisma.productReservation.findMany({ where: { templeId } }),
      this.prisma.templeEvent.findMany({ where: { templeId } }),
      this.prisma.templeAccessPass.findMany({ where: { templeId } }),
    ]);

    const verifiedPaymentsPaise = payments
      .filter((p) => ['VERIFIED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.paymentStatus))
      .reduce((acc, p) => acc + Math.round(Number(p.verifiedAmountInr || 0) * 100), 0);

    const verifiedRefundsPaise = refunds
      .filter((r) => r.status === 'REFUND_VERIFIED')
      .reduce((acc, r) => acc + Math.round(Number(r.refundedAmountInr || 0) * 100), 0);

    return {
      templeId,
      bookings: {
        total: bookings.length,
        confirmed: bookings.filter((b) => b.status === 'CONFIRMED').length,
        completed: bookings.filter((b) => b.status === 'COMPLETED').length,
        cancelled: bookings.filter((b) => b.status === 'CANCELLED_BY_DEVOTEE').length,
      },
      financials: {
        verifiedTemplePaymentsInr: Number((verifiedPaymentsPaise / 100).toFixed(2)),
        verifiedRefundsInr: Number((verifiedRefundsPaise / 100).toFixed(2)),
        netVerifiedTempleReceiptsInr: Number(
          ((verifiedPaymentsPaise - verifiedRefundsPaise) / 100).toFixed(2),
        ),
        note: 'Includes verified temple receipts only; excludes unverified submissions.',
      },
      inventory: {
        totalProducts: products.length,
        lowStockCount: products.filter((p) => p.availableStock <= p.lowStockThreshold).length,
        reservationsCount: reservations.length,
        collectedCount: reservations.filter((r) => r.status === 'COLLECTED').length,
      },
      events: {
        totalEvents: events.length,
        totalCheckIns: passes.filter((p) => p.status === 'CHECKED_IN').length,
      },
    };
  }

  async exportTempleBookingsCsv(templeId: number): Promise<string> {
    const bookings = await this.prisma.poojaBooking.findMany({
      where: { templeId },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });

    const header = [
      'BookingReference',
      'ServiceName',
      'Date',
      'Slot',
      'Status',
      'PaymentStatus',
      'TotalAmountINR',
    ]
      .map(sanitizeCsvCell)
      .join(',');

    const rows = bookings.map((b) =>
      [
        b.bookingReference,
        b.serviceNameSnapshot,
        b.bookingDate ? new Date(b.bookingDate).toISOString().slice(0, 10) : '',
        b.slotTimeLabel,
        b.status,
        b.paymentStatus,
        Number(b.totalAmountInr || 0).toFixed(2),
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );

    return [header, ...rows].join('\n');
  }

  async getAdminPlatformAnalytics() {
    const [templesCount, productsCount, reservationsCount, eventsCount, checkInsCount, reviewsCount] =
      await Promise.all([
        this.prisma.temple.count({ where: { status: { in: ['PUBLISHED', 'APPROVED'] } } }),
        this.prisma.templeProduct.count(),
        this.prisma.productReservation.count(),
        this.prisma.templeEvent.count(),
        this.prisma.templeAccessPass.count({ where: { status: 'CHECKED_IN' } }),
        this.prisma.templeReview.count(),
      ]);

    return {
      verifiedTemples: templesCount,
      totalProducts: productsCount,
      totalProductReservations: reservationsCount,
      totalEvents: eventsCount,
      totalQrCheckIns: checkInsCount,
      totalReviews: reviewsCount,
    };
  }

  private resolveDateRange(preset?: string, fromDate?: string, toDate?: string) {
    const now = new Date();
    let start: Date | null = fromDate ? new Date(fromDate) : null;
    let end: Date | null = toDate ? new Date(toDate) : null;

    if (preset === 'today') {
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
      end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
    } else if (preset === 'yesterday') {
      const y = new Date(now.getTime() - 86400000);
      start = new Date(Date.UTC(y.getUTCFullYear(), y.getUTCMonth(), y.getUTCDate(), 0, 0, 0));
      end = new Date(Date.UTC(y.getUTCFullYear(), y.getUTCMonth(), y.getUTCDate(), 23, 59, 59, 999));
    } else if (preset === '7d') {
      start = new Date(now.getTime() - 7 * 86400000);
      end = now;
    } else if (preset === '30d') {
      start = new Date(now.getTime() - 30 * 86400000);
      end = now;
    } else if (preset === 'this_month') {
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
      end = now;
    }

    if (start && Number.isNaN(start.getTime())) {
      throw new BadRequestException('Invalid fromDate');
    }
    if (end && Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid toDate');
    }
    if (start && end && end < start) {
      throw new BadRequestException('toDate must be on or after fromDate');
    }
    if (end && toDate && toDate.length <= 10) {
      end.setUTCHours(23, 59, 59, 999);
    }

    return {
      preset: preset || (fromDate || toDate ? 'custom' : 'all'),
      start,
      end,
      fromDate: start ? start.toISOString().slice(0, 10) : null,
      toDate: end ? end.toISOString().slice(0, 10) : null,
    };
  }

  private inDateRange(val: any, start: Date | null, end: Date | null): boolean {
    if (!start && !end) return true;
    if (!val) return true;
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return true;
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  }

  async getDetailedTempleReport(
    templeId: number,
    type: string = 'bookings',
    preset?: string,
    fromDate?: string,
    toDate?: string,
  ) {
    const allowed: TempleReportType[] = [
      'bookings',
      'payments',
      'refunds',
      'inventory',
      'low_stock',
      'events',
      'staff',
      'support',
    ];
    const reportType = (allowed.includes(type as TempleReportType) ? type : 'bookings') as TempleReportType;
    const range = this.resolveDateRange(preset, fromDate, toDate);

    let columns: string[] = [];
    let rows: string[][] = [];
    let summary: Record<string, string | number> = {};

    if (reportType === 'bookings') {
      const items = (await this.prisma.poojaBooking.findMany({ where: { templeId }, orderBy: { createdAt: 'desc' } }))
        .filter((b: any) => this.inDateRange(b.bookingDate || b.createdAt, range.start, range.end));
      columns = ['BookingReference', 'ServiceName', 'Date', 'Slot', 'Status', 'PaymentStatus', 'TotalAmountINR'];
      rows = items.map((b: any) => [
        b.bookingReference || String(b.id),
        b.serviceNameSnapshot || '',
        b.bookingDate ? new Date(b.bookingDate).toISOString().slice(0, 10) : '',
        b.slotTimeLabel || '',
        b.status || '',
        b.paymentStatus || '',
        Number(b.totalAmountInr || 0).toFixed(2),
      ]);
      summary = { totalBookings: rows.length };
    } else if (reportType === 'payments') {
      const items = (await this.prisma.poojaBookingPayment.findMany({ where: { templeId } }))
        .filter((p: any) => this.inDateRange(p.verifiedAt || p.createdAt, range.start, range.end));
      columns = ['BookingId', 'PaymentStatus', 'ExpectedINR', 'VerifiedINR', 'VerifiedAt'];
      rows = items.map((p: any) => [
        String(p.bookingId ?? ''),
        p.paymentStatus || '',
        Number(p.expectedAmountInr || 0).toFixed(2),
        Number(p.verifiedAmountInr || 0).toFixed(2),
        p.verifiedAt ? new Date(p.verifiedAt).toISOString().slice(0, 10) : '',
      ]);
      const verifiedInr = items
        .filter((p: any) => ['VERIFIED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.paymentStatus))
        .reduce((acc: number, p: any) => acc + Number(p.verifiedAmountInr || 0), 0);
      summary = { totalPaymentRecords: rows.length, verifiedAmountInr: Number(verifiedInr.toFixed(2)) };
    } else if (reportType === 'refunds') {
      const items = (await this.prisma.bookingRefund.findMany({ where: { templeId } }))
        .filter((r: any) => this.inDateRange(r.updatedAt || r.createdAt, range.start, range.end));
      columns = ['BookingId', 'Status', 'RefundedAmountINR', 'Reason', 'UpdatedAt'];
      rows = items.map((r: any) => [
        String(r.bookingId ?? ''),
        r.status || '',
        Number(r.refundedAmountInr || 0).toFixed(2),
        r.reason || '',
        r.updatedAt ? new Date(r.updatedAt).toISOString().slice(0, 10) : '',
      ]);
      summary = { totalRefunds: rows.length };
    } else if (reportType === 'inventory' || reportType === 'low_stock') {
      const allProducts = await this.prisma.templeProduct.findMany({ where: { templeId } });
      const items =
        reportType === 'low_stock'
          ? allProducts.filter((p: any) => Number(p.availableStock ?? 0) <= Number(p.lowStockThreshold ?? 0))
          : allProducts;
      columns = ['ProductId', 'Name', 'PriceINR', 'AvailableStock', 'LowStockThreshold', 'Active'];
      rows = items.map((p: any) => [
        String(p.id),
        p.name || '',
        Number(p.priceInr || 0).toFixed(2),
        String(p.availableStock ?? 0),
        String(p.lowStockThreshold ?? 0),
        p.isActive === false ? 'INACTIVE' : 'ACTIVE',
      ]);
      summary = { totalItems: rows.length };
    } else if (reportType === 'events') {
      const [events, passes] = await Promise.all([
        this.prisma.templeEvent.findMany({ where: { templeId } }),
        this.prisma.templeAccessPass.findMany({ where: { templeId } }),
      ]);
      const items = events.filter((e: any) => this.inDateRange(e.startDate || e.createdAt, range.start, range.end));
      columns = ['EventId', 'Title', 'StartDate', 'Capacity', 'Status', 'TotalCheckIns'];
      rows = items.map((e: any) => [
        String(e.id),
        e.title || '',
        e.startDate ? new Date(e.startDate).toISOString().slice(0, 10) : '',
        String(e.capacity ?? 0),
        e.status || '',
        String(passes.filter((p: any) => p.eventId === e.id && p.status === 'CHECKED_IN').length),
      ]);
      summary = { totalEvents: rows.length };
    } else if (reportType === 'staff') {
      const items = await (this.prisma as any).templeMembership.findMany({ where: { templeId } });
      columns = ['MemberId', 'UserId', 'Role', 'Status', 'PermissionsCount'];
      rows = items.map((m: any) => [
        String(m.id ?? ''),
        String(m.userId ?? ''),
        m.role || '',
        m.status || '',
        String(Array.isArray(m.permissions) ? m.permissions.length : 0),
      ]);
      summary = { totalStaff: rows.length };
    } else {
      const items = (await this.prisma.supportTicket.findMany({ where: { templeId } }))
        .filter((t: any) => this.inDateRange(t.createdAt, range.start, range.end));
      columns = ['TicketId', 'Category', 'Priority', 'Status', 'Subject', 'CreatedAt'];
      rows = items.map((t: any) => [
        String(t.id),
        t.category || '',
        t.priority || '',
        t.status || '',
        t.subject || '',
        t.createdAt ? new Date(t.createdAt).toISOString().slice(0, 10) : '',
      ]);
      summary = { totalTickets: rows.length };
    }

    return {
      templeId,
      reportType,
      dateRange: {
        preset: range.preset,
        fromDate: range.fromDate,
        toDate: range.toDate,
      },
      columns,
      rows,
      summary,
    };
  }

  async exportTempleReportCsv(
    templeId: number,
    type?: string,
    preset?: string,
    fromDate?: string,
    toDate?: string,
  ): Promise<string> {
    const report = await this.getDetailedTempleReport(templeId, type, preset, fromDate, toDate);
    const header = report.columns.map(sanitizeCsvCell).join(',');
    const body = report.rows.map((r) => r.map(sanitizeCsvCell).join(','));
    return [header, ...body].join('\n');
  }

  async exportTempleReportPdf(
    templeId: number,
    type?: string,
    preset?: string,
    fromDate?: string,
    toDate?: string,
  ): Promise<Buffer> {
    const report = await this.getDetailedTempleReport(templeId, type, preset, fromDate, toDate);
    return buildUnicodeReportPdfBuffer({
      title: `Temple #${templeId} — ${report.reportType.toUpperCase()} Report`,
      subtitle: `Report Type: ${report.reportType} | Records: ${report.rows.length}`,
      dateRangeLabel: `Range: ${report.dateRange.preset} (${report.dateRange.fromDate || 'All'} to ${report.dateRange.toDate || 'All'})`,
      columns: report.columns,
      rows: report.rows,
      summary: report.summary,
    });
  }

  async exportAdminPlatformReportCsv(): Promise<string> {
    const analytics = await this.getAdminPlatformAnalytics();
    const header = ['Metric', 'Value'].map(sanitizeCsvCell).join(',');
    const entries = Object.entries(analytics).map(([k, v]) => [k, v].map(sanitizeCsvCell).join(','));
    return [header, ...entries].join('\n');
  }

  async exportAdminPlatformReportPdf(): Promise<Buffer> {
    const analytics = await this.getAdminPlatformAnalytics();
    return buildUnicodeReportPdfBuffer({
      title: 'Platform Operations Analytics Report',
      subtitle: 'Super Admin Consolidated Platform Summary',
      columns: ['Metric', 'Value'],
      rows: Object.entries(analytics).map(([k, v]) => [k, String(v)]),
    });
  }
}

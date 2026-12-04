import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { TokenService } from '../src/common/security/token.service';
import { PoojaBookingsModule } from '../src/modules/pooja-bookings/pooja-bookings.module';
import { PoojaPaymentsModule } from '../src/modules/pooja-payments/pooja-payments.module';
import { createM4PrismaMock } from './m4-prisma-mock';

export const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export function createM5PrismaMock() {
  const { prismaMock, state } = createM4PrismaMock();
  let nextM5Id = 5000;

  // Add an EDITOR and VIEWER membership on temple 1 for RBAC tests
  state.users.push(
    {
      id: 23,
      phoneNumber: '9000000023',
      fullName: 'Temple Editor',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'APPROVED',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
    },
    {
      id: 24,
      phoneNumber: '9000000024',
      fullName: 'Temple Viewer',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'APPROVED',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
    },
  );
  state.memberships.push(
    { id: 4, templeId: 1, userId: 23, role: 'EDITOR', status: 'APPROVED' },
    { id: 5, templeId: 1, userId: 24, role: 'VIEWER', status: 'APPROVED' },
  );

  // Enable M5 flags in test helper by default unless a test overrides them
  const enableAllM5Flags = () => {
    const keys = [
      'pooja_paid_booking_enabled',
      'pooja_manual_payment_enabled',
      'temple_payment_accounts_enabled',
      'devotee_kyc_enabled',
      'pooja_payment_website_enabled',
      'pooja_payment_android_enabled',
      'pooja_payment_ios_enabled',
      'pooja_refunds_enabled',
    ];
    for (const key of keys) {
      const idx = state.appSettings.findIndex((s) => s.key === key);
      if (idx >= 0) state.appSettings[idx].value = 'true';
      else state.appSettings.push({ id: ++nextM5Id, key, value: 'true' });
    }
  };

  const paymentAccounts: any[] = [];
  const paymentAccountVersions: any[] = [];
  const paymentAccountDocs: any[] = [];
  const verificationPolicies: any[] = [];
  const identityVerifications: any[] = [];
  const verificationDocs: any[] = [];
  const privateAccessLogs: any[] = [];
  const bookingPayments: any[] = [];
  const paymentSubmissions: any[] = [];
  const paymentHistory: any[] = [];
  const bookingReceipts: any[] = [];
  const bookingRefunds: any[] = [];
  const paymentDisputes: any[] = [];

  const enrichAccount = (acc: any) => ({
    ...acc,
    versions: paymentAccountVersions
      .filter((v) => v.accountId === acc.id)
      .sort((a, b) => b.versionNumber - a.versionNumber),
    documents: paymentAccountDocs.filter((d) => d.accountId === acc.id),
  });

  const enrichVerification = (v: any) => ({
    ...v,
    documents: verificationDocs.filter((d) => d.verificationId === v.id && d.status !== 'REMOVED'),
  });

  const enrichPayment = (p: any) => {
    const b = state.bookings.find((x) => x.id === p.bookingId) || null;
    return {
      ...p,
      booking: b
        ? {
            ...b,
            temple: state.temples.find((t) => t.id === b.templeId) || null,
            service: state.services.find((s) => s.id === b.serviceId) || null,
            slot: state.slots.find((sl) => sl.id === b.slotId) || null,
            user: state.users.find((u) => u.id === b.userId) || null,
          }
        : null,
      submissions: paymentSubmissions
        .filter((s) => s.paymentId === p.id)
        .sort((a, b) => b.id - a.id),
      statusHistory: paymentHistory.filter((h) => h.paymentId === p.id),
    };
  };

  // Patch poojaBooking.findUnique to include payment, receipt, refunds
  const origBookingFindUnique = prismaMock.poojaBooking.findUnique;
  prismaMock.poojaBooking.findUnique = jest.fn(async (args: any) => {
    const res = await origBookingFindUnique(args);
    if (!res) return null;
    const pay = bookingPayments.find((p) => p.bookingId === res.id);
    return {
      ...res,
      payment: pay ? enrichPayment(pay) : null,
      receipt: bookingReceipts.find((r) => r.bookingId === res.id) || null,
      refunds: bookingRefunds.filter((rf) => rf.bookingId === res.id),
    };
  });

  Object.assign(prismaMock, {
    templePaymentAccount: {
      findMany: jest.fn(async ({ where }: any) =>
        paymentAccounts
          .filter(
            (a) =>
              (where?.templeId === undefined || a.templeId === where.templeId) &&
              (where?.status === undefined || a.status === where.status),
          )
          .map(enrichAccount),
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        const a = paymentAccounts.find((x) => x.id === where.id) || null;
        return a ? enrichAccount(a) : null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        const a = paymentAccounts.find(
          (x) =>
            (where?.templeId === undefined || x.templeId === where.templeId) &&
            (where?.status === undefined || x.status === where.status) &&
            (where?.activeVersionId?.not === null ? x.activeVersionId !== null : true),
        );
        return a ? enrichAccount(a) : null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        paymentAccounts.push(row);
        return enrichAccount(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = paymentAccounts.findIndex((a) => a.id === where.id);
        paymentAccounts[idx] = { ...paymentAccounts[idx], ...data, updatedAt: new Date() };
        return enrichAccount(paymentAccounts[idx]);
      }),
    },
    templePaymentAccountVersion: {
      findUnique: jest.fn(async ({ where }: any) =>
        paymentAccountVersions.find((v) => v.id === where.id) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), ...data };
        paymentAccountVersions.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = paymentAccountVersions.findIndex((v) => v.id === where.id);
        paymentAccountVersions[idx] = { ...paymentAccountVersions[idx], ...data };
        return paymentAccountVersions[idx];
      }),
    },
    templePaymentAccountDocument: {
      count: jest.fn(async ({ where }: any) =>
        paymentAccountDocs.filter(
          (d) =>
            (where?.accountId === undefined || d.accountId === where.accountId) &&
            (where?.versionId === undefined || d.versionId === where.versionId),
        ).length,
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        paymentAccountDocs.find((d) => d.id === where.id) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), ...data };
        paymentAccountDocs.push(row);
        return row;
      }),
    },
    verificationPolicy: {
      findMany: jest.fn(async ({ where }: any) =>
        verificationPolicies.filter((p) => where?.isActive === undefined || p.isActive === where.isActive),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        verificationPolicies.find((p) => p.id === where.id) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        verificationPolicies.push(row);
        return row;
      }),
    },
    userIdentityVerification: {
      findMany: jest.fn(async ({ where }: any) =>
        identityVerifications
          .filter((v) => where?.status === undefined || v.status === where.status)
          .map(enrichVerification),
      ),
      findFirst: jest.fn(async ({ where }: any) => {
        const list = identityVerifications
          .filter((v) => {
            if (where?.userId !== undefined && v.userId !== where.userId) return false;
            if (where?.status?.in && !where.status.in.includes(v.status)) return false;
            return true;
          })
          .sort((a, b) => b.id - a.id);
        return list[0] ? enrichVerification(list[0]) : null;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const v = identityVerifications.find((x) => x.id === where.id) || null;
        return v ? enrichVerification(v) : null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        identityVerifications.push(row);
        return enrichVerification(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = identityVerifications.findIndex((x) => x.id === where.id);
        identityVerifications[idx] = { ...identityVerifications[idx], ...data, updatedAt: new Date() };
        return enrichVerification(identityVerifications[idx]);
      }),
    },
    userVerificationDocument: {
      findUnique: jest.fn(async ({ where }: any) =>
        verificationDocs.find((d) => d.id === where.id) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), ...data };
        verificationDocs.push(row);
        return row;
      }),
    },
    privateDocumentAccessLog: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), ...data };
        privateAccessLogs.push(row);
        return row;
      }),
    },
    poojaBookingPayment: {
      findMany: jest.fn(async ({ where }: any) =>
        bookingPayments
          .filter(
            (p) =>
              (where?.templeId === undefined || p.templeId === where.templeId) &&
              (where?.paymentStatus === undefined || p.paymentStatus === where.paymentStatus),
          )
          .map(enrichPayment),
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        const p =
          bookingPayments.find((x) =>
            where.id ? x.id === where.id : x.bookingId === where.bookingId,
          ) || null;
        return p ? enrichPayment(p) : null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        bookingPayments.push(row);
        return enrichPayment(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = bookingPayments.findIndex((x) => x.id === where.id);
        bookingPayments[idx] = { ...bookingPayments[idx], ...data, updatedAt: new Date() };
        return enrichPayment(bookingPayments[idx]);
      }),
    },
    bookingPaymentSubmission: {
      findUnique: jest.fn(async ({ where }: any) =>
        paymentSubmissions.find((s) => s.idempotencyKey === where.idempotencyKey) || null,
      ),
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          paymentSubmissions.find((s) => {
            if (where?.templeId !== undefined && s.templeId !== where.templeId) return false;
            if (where?.paymentMethod !== undefined && s.paymentMethod !== where.paymentMethod) return false;
            if (where?.normalizedTransactionRef !== undefined && s.normalizedTransactionRef !== where.normalizedTransactionRef) return false;
            if (where?.bookingId?.not !== undefined && s.bookingId === where.bookingId.not) return false;
            if (where?.status !== undefined) {
              if (typeof where.status === 'string' && s.status !== where.status) return false;
              if (where.status.not !== undefined && s.status === where.status.not) return false;
            }
            return true;
          }) || null
        );
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), ...data };
        paymentSubmissions.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = paymentSubmissions.findIndex((s) => s.id === where.id);
        paymentSubmissions[idx] = { ...paymentSubmissions[idx], ...data };
        return paymentSubmissions[idx];
      }),
    },
    paymentStatusHistory: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), ...data };
        paymentHistory.push(row);
        return row;
      }),
    },
    bookingReceipt: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, issuedAt: new Date(), ...data };
        bookingReceipts.push(row);
        return row;
      }),
    },
    bookingRefund: {
      findMany: jest.fn(async ({ where }: any) =>
        bookingRefunds.filter(
          (r) =>
            (where?.templeId === undefined || r.templeId === where.templeId) &&
            (where?.status === undefined || r.status === where.status),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        const r = bookingRefunds.find((x) => x.id === where.id) || null;
        if (!r) return null;
        return { ...r, payment: bookingPayments.find((p) => p.id === r.paymentId) || null };
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        bookingRefunds.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = bookingRefunds.findIndex((x) => x.id === where.id);
        bookingRefunds[idx] = { ...bookingRefunds[idx], ...data, updatedAt: new Date() };
        return bookingRefunds[idx];
      }),
    },
    paymentDispute: {
      findMany: jest.fn(async ({ where }: any) =>
        paymentDisputes.filter(
          (d) =>
            (where?.templeId === undefined || d.templeId === where.templeId) &&
            (where?.status === undefined || d.status === where.status),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        paymentDisputes.find((x) => x.id === where.id) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextM5Id, createdAt: new Date(), updatedAt: new Date(), ...data };
        paymentDisputes.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = paymentDisputes.findIndex((x) => x.id === where.id);
        paymentDisputes[idx] = { ...paymentDisputes[idx], ...data, updatedAt: new Date() };
        return paymentDisputes[idx];
      }),
    },
  });

  return {
    prismaMock,
    enableAllM5Flags,
    state: {
      ...state,
      paymentAccounts,
      paymentAccountVersions,
      paymentAccountDocs,
      verificationPolicies,
      identityVerifications,
      verificationDocs,
      privateAccessLogs,
      bookingPayments,
      paymentSubmissions,
      paymentHistory,
      bookingReceipts,
      bookingRefunds,
      paymentDisputes,
    },
  };
}

export async function createM5TestApp(enableFlags = true) {
  const { prismaMock, state, enableAllM5Flags } = createM5PrismaMock();
  if (enableFlags) enableAllM5Flags();

  const moduleRef = await Test.createTestingModule({
    imports: [PrismaModule, SecurityModule, PoojaBookingsModule, PoojaPaymentsModule],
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

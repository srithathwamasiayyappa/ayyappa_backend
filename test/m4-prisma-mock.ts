import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { TokenService } from '../src/common/security/token.service';
import { PoojaBookingsModule } from '../src/modules/pooja-bookings/pooja-bookings.module';

export function createM4PrismaMock() {
  let nextId = 100;

  const users: any[] = [
    {
      id: 10,
      phoneNumber: '9000000010',
      email: 'devotee1@example.com',
      fullName: 'Devotee One',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'NONE',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }],
    },
    {
      id: 11,
      phoneNumber: '9000000011',
      email: 'devotee2@example.com',
      fullName: 'Devotee Two',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'NONE',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }],
    },
    {
      id: 20,
      phoneNumber: '9000000020',
      email: 'dk1@example.com',
      fullName: 'Dharmakartha One',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'APPROVED',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
    },
    {
      id: 21,
      phoneNumber: '9000000021',
      email: 'dk2@example.com',
      fullName: 'Dharmakartha Two',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'APPROVED',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
    },
    {
      id: 22,
      phoneNumber: '9000000022',
      email: 'priest1@example.com',
      fullName: 'Temple Priest One',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'APPROVED',
      preferredLang: 'en',
      userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
    },
  ];

  const admins: any[] = [
    {
      id: 1,
      email: 'admin@saranamayyappa.in',
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  ];

  const temples: any[] = [
    {
      id: 1,
      slug: 'sabarimala-sannidhanam',
      name: 'Sabarimala Ayyappa Temple',
      city: 'Pathanamthitta',
      state: 'Kerala',
      address: 'Sannidhanam',
      status: 'PUBLISHED',
      isVerified: true,
    },
    {
      id: 2,
      slug: 'other-temple',
      name: 'Other Shrine',
      city: 'Hyderabad',
      state: 'Telangana',
      address: 'Banjara Hills',
      status: 'PUBLISHED',
      isVerified: true,
    },
    {
      id: 3,
      slug: 'unapproved-temple',
      name: 'Draft Shrine',
      city: 'Kochi',
      state: 'Kerala',
      address: 'MG Road',
      status: 'PENDING_APPROVAL',
      isVerified: false,
    },
  ];

  const memberships: any[] = [
    { id: 1, templeId: 1, userId: 20, role: 'OWNER', status: 'APPROVED' },
    { id: 2, templeId: 1, userId: 22, role: 'PRIEST', status: 'APPROVED' },
    { id: 3, templeId: 2, userId: 21, role: 'OWNER', status: 'APPROVED' },
  ];

  const categories: any[] = [
    {
      id: 1,
      code: 'ABHISHEKAM',
      slug: 'abhishekam',
      name: 'Abhishekam',
      description: 'Sacred Abhishekam rituals',
      displayOrder: 1,
      isActive: true,
      translationsJson: null,
    },
    {
      id: 2,
      code: 'ARCHANA',
      slug: 'archana',
      name: 'Archana',
      description: 'Sacred Archana sevas',
      displayOrder: 2,
      isActive: true,
      translationsJson: null,
    },
  ];

  const templates: any[] = [
    {
      id: 1,
      categoryId: 1,
      slug: 'neyyabhishekam',
      name: 'Neyyabhishekam',
      deityName: 'Lord Ayyappa',
      defaultDurationMin: 30,
      defaultDeliveryType: 'ABHISHEKAM',
      isActive: true,
    },
  ];

  const services: any[] = [];
  const schedules: any[] = [];
  const exceptions: any[] = [];
  const slots: any[] = [];
  const bookings: any[] = [];
  const participants: any[] = [];
  const statusHistory: any[] = [];
  const appSettings: any[] = [];
  const auditLogs: any[] = [];
  const customerNotifications: any[] = [];
  const ownerNotifications: any[] = [];
  const userSessions: any[] = [];
  const adminSessions: any[] = [];

  const matchNumberCond = (val: number, cond: any): boolean => {
    if (cond === undefined) return true;
    if (typeof cond === 'number') return val === cond;
    if (cond.lte !== undefined && !(val <= cond.lte)) return false;
    if (cond.gte !== undefined && !(val >= cond.gte)) return false;
    if (cond.lt !== undefined && !(val < cond.lt)) return false;
    if (cond.gt !== undefined && !(val > cond.gt)) return false;
    return true;
  };

  const matchStringOrEnum = (val: any, cond: any): boolean => {
    if (cond === undefined) return true;
    if (typeof cond === 'string' || typeof cond === 'number' || typeof cond === 'boolean') {
      return val === cond;
    }
    if (cond.in && !cond.in.includes(val)) return false;
    if (cond.notIn && cond.notIn.includes(val)) return false;
    if (cond.not !== undefined && val === cond.not) return false;
    if (cond.contains && !String(val || '').toLowerCase().includes(String(cond.contains).toLowerCase())) return false;
    return true;
  };

  const matchDateCond = (val: Date, cond: any): boolean => {
    if (cond === undefined) return true;
    const t = new Date(val).getTime();
    if (cond instanceof Date) return t === cond.getTime();
    if (cond.gte && !(t >= new Date(cond.gte).getTime())) return false;
    if (cond.lte && !(t <= new Date(cond.lte).getTime())) return false;
    if (cond.gt && !(t > new Date(cond.gt).getTime())) return false;
    if (cond.lt && !(t < new Date(cond.lt).getTime())) return false;
    return true;
  };

  const enrichService = (s: any) => ({
    ...s,
    category: categories.find((c) => c.id === s.categoryId) || null,
    template: templates.find((t) => t.id === s.templateId) || null,
    temple: temples.find((t) => t.id === s.templeId) || null,
    schedules: schedules.filter((sc) => sc.serviceId === s.id && sc.isActive),
  });

  const enrichSlot = (sl: any) => ({
    ...sl,
    service: services.find((s) => s.id === sl.serviceId) || null,
    schedule: schedules.find((sc) => sc.id === sl.scheduleId) || null,
    assignedMembership: memberships.find((m) => m.id === sl.assignedMembershipId)
      ? {
          ...memberships.find((m) => m.id === sl.assignedMembershipId),
          user: users.find((u) => u.id === memberships.find((m) => m.id === sl.assignedMembershipId)?.userId) || null,
        }
      : null,
  });

  const enrichBooking = (b: any) => ({
    ...b,
    user: users.find((u) => u.id === b.userId) || null,
    temple: temples.find((t) => t.id === b.templeId) || null,
    service: services.find((s) => s.id === b.serviceId) || null,
    slot: slots.find((sl) => sl.id === b.slotId) || null,
    participants: participants.filter((p) => p.bookingId === b.id),
    statusHistory: statusHistory.filter((h) => h.bookingId === b.id),
    assignedMembership: memberships.find((m) => m.id === b.assignedMembershipId)
      ? {
          ...memberships.find((m) => m.id === b.assignedMembershipId),
          user: users.find((u) => u.id === memberships.find((m) => m.id === b.assignedMembershipId)?.userId) || null,
        }
      : null,
  });

  const mock: any = {
    $transaction: jest.fn(async (fn: any) => fn(mock)),
    appUser: {
      findUnique: jest.fn(async ({ where }: any) => {
        const u = users.find((x) => x.id === where.id) || null;
        if (!u) return null;
        return { ...u };
      }),
    },
    adminUser: {
      findUnique: jest.fn(async ({ where }: any) => admins.find((a) => a.id === where.id) || null),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => {
        const row = { revokedAt: null, ...data };
        userSessions.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const s = userSessions.find((x) => x.id === where.id) || null;
        if (!s) return null;
        return {
          ...s,
          user: users.find((u) => u.id === s.userId) || null,
        };
      }),
    },
    adminSession: {
      create: jest.fn(async ({ data }: any) => {
        const row = { revokedAt: null, ...data };
        adminSessions.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const s = adminSessions.find((x) => x.id === where.id) || null;
        if (!s) return null;
        return {
          ...s,
          admin: admins.find((a) => a.id === s.adminId) || null,
        };
      }),
    },
    temple: {
      findUnique: jest.fn(async ({ where }: any) => temples.find((t) => t.id === where.id) || null),
    },
    templeMembership: {
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          memberships.find(
            (m) =>
              (where.templeId === undefined || m.templeId === where.templeId) &&
              (where.userId === undefined || m.userId === where.userId) &&
              (where.status === undefined || m.status === where.status),
          ) || null
        );
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where?.userId_templeId) {
          return (
            memberships.find(
              (m) =>
                m.userId === where.userId_templeId.userId &&
                m.templeId === where.userId_templeId.templeId,
            ) || null
          );
        }
        return memberships.find((m) => m.id === where.id) || null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        memberships.filter(
          (m) =>
            (where?.templeId === undefined || m.templeId === where.templeId) &&
            (where?.status === undefined || m.status === where.status) &&
            (where?.role === undefined || matchStringOrEnum(m.role, where.role)),
        ),
      ),
    },
    appSetting: {
      findMany: jest.fn(async ({ where }: any) =>
        appSettings.filter((s) => !where?.key || matchStringOrEnum(s.key, where.key)),
      ),
      upsert: jest.fn(async ({ where, update, create }: any) => {
        const idx = appSettings.findIndex((s) => s.key === where.key);
        if (idx >= 0) {
          appSettings[idx] = { ...appSettings[idx], ...update };
          return appSettings[idx];
        }
        const row = { id: ++nextId, ...create };
        appSettings.push(row);
        return row;
      }),
    },
    adminAuditLog: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      }),
    },
    customerNotification: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), ...data };
        customerNotifications.push(row);
        return row;
      }),
    },
    ownerNotification: {
      createMany: jest.fn(async ({ data }: any) => {
        for (const item of data) {
          ownerNotifications.push({ id: ++nextId, createdAt: new Date(), ...item });
        }
        return { count: data.length };
      }),
    },
    poojaServiceCategory: {
      findMany: jest.fn(async ({ where }: any) =>
        categories.filter((c) => where?.isActive === undefined || c.isActive === where.isActive),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        categories.find((c) => (where.id ? c.id === where.id : c.slug === where.slug)) || null,
      ),
      findFirst: jest.fn(async ({ where }: any) => {
        if (where?.OR) {
          return categories.find((c) => where.OR.some((cond: any) => c.code === cond.code || c.slug === cond.slug)) || null;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), updatedAt: new Date(), ...data };
        categories.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = categories.findIndex((c) => c.id === where.id);
        categories[idx] = { ...categories[idx], ...data, updatedAt: new Date() };
        return categories[idx];
      }),
    },
    poojaServiceTemplate: {
      findMany: jest.fn(async ({ where }: any) =>
        templates
          .filter(
            (t) =>
              (where?.categoryId === undefined || t.categoryId === where.categoryId) &&
              (where?.isActive === undefined || t.isActive === where.isActive),
          )
          .map((t) => ({ ...t, category: categories.find((c) => c.id === t.categoryId) || null })),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        templates.find((t) => (where.id ? t.id === where.id : t.slug === where.slug)) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), updatedAt: new Date(), ...data };
        templates.push(row);
        return { ...row, category: categories.find((c) => c.id === row.categoryId) || null };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = templates.findIndex((t) => t.id === where.id);
        templates[idx] = { ...templates[idx], ...data, updatedAt: new Date() };
        return { ...templates[idx], category: categories.find((c) => c.id === templates[idx].categoryId) || null };
      }),
    },
    templePoojaService: {
      findMany: jest.fn(async ({ where }: any) =>
        services
          .filter((s) => {
            if (where?.templeId !== undefined && s.templeId !== where.templeId) return false;
            if (where?.categoryId !== undefined && s.categoryId !== where.categoryId) return false;
            if (where?.status !== undefined && s.status !== where.status) return false;
            if (where?.deliveryType !== undefined && s.deliveryType !== where.deliveryType) return false;
            if (where?.pricingModel !== undefined && s.pricingModel !== where.pricingModel) return false;
            if (where?.OR) {
              const matched = where.OR.some((cond: any) =>
                Object.entries(cond).some(([k, v]) => matchStringOrEnum(s[k], v)),
              );
              if (!matched) return false;
            }
            return true;
          })
          .map(enrichService),
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        let s: any = null;
        if (where.id) s = services.find((x) => x.id === where.id) || null;
        else if (where.templeId_slug) {
          s =
            services.find(
              (x) =>
                x.templeId === where.templeId_slug.templeId &&
                x.slug === where.templeId_slug.slug,
            ) || null;
        }
        return s ? enrichService(s) : null;
      }),
      count: jest.fn(async ({ where }: any) =>
        services.filter(
          (s) =>
            (where?.templeId === undefined || s.templeId === where.templeId) &&
            (where?.status === undefined || s.status === where.status),
        ).length,
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), updatedAt: new Date(), ...data };
        services.push(row);
        return enrichService(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = services.findIndex((s) => s.id === where.id);
        services[idx] = { ...services[idx], ...data, updatedAt: new Date() };
        return enrichService(services[idx]);
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = services.findIndex((s) => s.id === where.id);
        if (idx >= 0) services.splice(idx, 1);
      }),
    },
    templePoojaSchedule: {
      findMany: jest.fn(async ({ where }: any) =>
        schedules.filter(
          (sc) =>
            (where?.templeId === undefined || sc.templeId === where.templeId) &&
            (where?.serviceId === undefined || sc.serviceId === where.serviceId) &&
            (where?.isActive === undefined || sc.isActive === where.isActive),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) => schedules.find((sc) => sc.id === where.id) || null),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), updatedAt: new Date(), ...data };
        schedules.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = schedules.findIndex((sc) => sc.id === where.id);
        schedules[idx] = { ...schedules[idx], ...data, updatedAt: new Date() };
        return schedules[idx];
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = schedules.findIndex((sc) => sc.id === where.id);
        if (idx >= 0) schedules.splice(idx, 1);
      }),
    },
    templePoojaScheduleException: {
      findMany: jest.fn(async ({ where }: any) =>
        exceptions.filter(
          (ex) =>
            (where?.templeId === undefined || ex.templeId === where.templeId) &&
            (where?.serviceId === undefined || ex.serviceId === where.serviceId) &&
            (where?.exceptionDate === undefined || matchDateCond(ex.exceptionDate, where.exceptionDate)),
        ),
      ),
      findUnique: jest.fn(async ({ where }: any) => exceptions.find((ex) => ex.id === where.id) || null),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), ...data };
        exceptions.push(row);
        return row;
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = exceptions.findIndex((ex) => ex.id === where.id);
        if (idx >= 0) exceptions.splice(idx, 1);
      }),
    },
    templePoojaSlot: {
      findMany: jest.fn(async ({ where }: any) =>
        slots
          .filter(
            (sl) =>
              (where?.templeId === undefined || sl.templeId === where.templeId) &&
              (where?.serviceId === undefined || sl.serviceId === where.serviceId) &&
              (where?.slotDate === undefined || matchDateCond(sl.slotDate, where.slotDate)) &&
              (where?.status === undefined || matchStringOrEnum(sl.status, where.status)),
          )
          .map(enrichSlot),
      ),
      findFirst: jest.fn(async ({ where }: any) => {
        const found = slots.find((sl) => {
          if (where?.id !== undefined && !matchStringOrEnum(sl.id, where.id)) return false;
          if (where?.templeId !== undefined && sl.templeId !== where.templeId) return false;
          if (where?.assignedMembershipId !== undefined && sl.assignedMembershipId !== where.assignedMembershipId) return false;
          if (where?.status !== undefined && !matchStringOrEnum(sl.status, where.status)) return false;
          if (where?.startAt !== undefined && !matchDateCond(sl.startAt, where.startAt)) return false;
          if (where?.endAt !== undefined && !matchDateCond(sl.endAt, where.endAt)) return false;
          return true;
        });
        return found ? enrichSlot(found) : null;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        let sl: any = null;
        if (where.id) sl = slots.find((x) => x.id === where.id) || null;
        else if (where.serviceId_slotDate_startTime) {
          const k = where.serviceId_slotDate_startTime;
          sl =
            slots.find(
              (x) =>
                x.serviceId === k.serviceId &&
                new Date(x.slotDate).getTime() === new Date(k.slotDate).getTime() &&
                x.startTime === k.startTime,
            ) || null;
        }
        return sl ? enrichSlot(sl) : null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = {
          id: ++nextId,
          reservedBookings: 0,
          reservedParticipants: 0,
          confirmedBookings: 0,
          confirmedParticipants: 0,
          assignedMembershipId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        slots.push(row);
        return enrichSlot(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = slots.findIndex((sl) => sl.id === where.id);
        const cur = { ...slots[idx] };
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
        slots[idx] = cur;
        return enrichSlot(cur);
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (let i = 0; i < slots.length; i++) {
          const sl = slots[i];
          if (where.id !== undefined && sl.id !== where.id) continue;
          if (where.templeId !== undefined && sl.templeId !== where.templeId) continue;
          if (where.serviceId !== undefined && sl.serviceId !== where.serviceId) continue;
          if (where.slotDate !== undefined && !matchDateCond(sl.slotDate, where.slotDate)) continue;
          if (where.startTime !== undefined && sl.startTime !== where.startTime) continue;
          if (where.status !== undefined && !matchStringOrEnum(sl.status, where.status)) continue;
          if (!matchNumberCond(sl.reservedBookings, where.reservedBookings)) continue;
          if (!matchNumberCond(sl.reservedParticipants, where.reservedParticipants)) continue;

          count++;
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && 'increment' in (v as any)) {
              sl[k] = (sl[k] || 0) + (v as any).increment;
            } else if (v && typeof v === 'object' && 'decrement' in (v as any)) {
              sl[k] = (sl[k] || 0) - (v as any).decrement;
            } else {
              sl[k] = v;
            }
          }
          sl.updatedAt = new Date();
        }
        return { count };
      }),
    },
    poojaBooking: {
      findMany: jest.fn(async ({ where }: any) =>
        bookings
          .filter((b) => {
            if (where?.userId !== undefined && b.userId !== where.userId) return false;
            if (where?.templeId !== undefined && b.templeId !== where.templeId) return false;
            if (where?.serviceId !== undefined && b.serviceId !== where.serviceId) return false;
            if (where?.slotId !== undefined && b.slotId !== where.slotId) return false;
            if (where?.status !== undefined && !matchStringOrEnum(b.status, where.status)) return false;
            if (where?.holdExpiresAt !== undefined && (!b.holdExpiresAt || !matchDateCond(b.holdExpiresAt, where.holdExpiresAt))) return false;
            if (where?.bookingDate !== undefined && !matchDateCond(b.bookingDate, where.bookingDate)) return false;
            return true;
          })
          .map(enrichBooking),
      ),
      findFirst: jest.fn(async ({ where }: any) => {
        const found = bookings.find((b) => {
          if (where?.id !== undefined && !matchStringOrEnum(b.id, where.id)) return false;
          if (where?.templeId !== undefined && b.templeId !== where.templeId) return false;
          if (where?.assignedMembershipId !== undefined && b.assignedMembershipId !== where.assignedMembershipId) return false;
          if (where?.status !== undefined && !matchStringOrEnum(b.status, where.status)) return false;
          if (where?.slot) {
            const sl = slots.find((x) => x.id === b.slotId);
            if (!sl) return false;
            if (where.slot.startAt && !matchDateCond(sl.startAt, where.slot.startAt)) return false;
            if (where.slot.endAt && !matchDateCond(sl.endAt, where.slot.endAt)) return false;
          }
          return true;
        });
        return found ? enrichBooking(found) : null;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        let b: any = null;
        if (where.id) b = bookings.find((x) => x.id === where.id) || null;
        else if (where.idempotencyKey) b = bookings.find((x) => x.idempotencyKey === where.idempotencyKey) || null;
        else if (where.bookingReference) b = bookings.find((x) => x.bookingReference === where.bookingReference) || null;
        return b ? enrichBooking(b) : null;
      }),
      count: jest.fn(async ({ where }: any) =>
        bookings.filter(
          (b) =>
            (where?.serviceId === undefined || b.serviceId === where.serviceId) &&
            (where?.templeId === undefined || b.templeId === where.templeId),
        ).length,
      ),
      groupBy: jest.fn(async ({ where }: any) => {
        const map = new Map<string, number>();
        for (const b of bookings) {
          if (where?.templeId !== undefined && b.templeId !== where.templeId) continue;
          map.set(b.status, (map.get(b.status) || 0) + 1);
        }
        return Array.from(map.entries()).map(([status, count]) => ({
          status,
          _count: { _all: count },
        }));
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = {
          id: ++nextId,
          assignedMembershipId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        bookings.push(row);
        return enrichBooking(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = bookings.findIndex((b) => b.id === where.id);
        bookings[idx] = { ...bookings[idx], ...data, updatedAt: new Date() };
        return enrichBooking(bookings[idx]);
      }),
    },
    poojaBookingParticipant: {
      createMany: jest.fn(async ({ data }: any) => {
        for (const p of data) {
          participants.push({ id: ++nextId, ...p });
        }
        return { count: data.length };
      }),
    },
    poojaBookingStatusHistory: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: ++nextId, createdAt: new Date(), ...data };
        statusHistory.push(row);
        return row;
      }),
    },
  };

  return {
    prismaMock: mock,
    state: {
      users,
      admins,
      temples,
      memberships,
      categories,
      templates,
      services,
      schedules,
      exceptions,
      slots,
      bookings,
      participants,
      statusHistory,
      appSettings,
      auditLogs,
    },
  };
}

export async function createM4TestApp() {
  const { prismaMock, state } = createM4PrismaMock();

  const moduleRef = await Test.createTestingModule({
    imports: [PrismaModule, SecurityModule, PoojaBookingsModule],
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
    admin: (await tokenService.issueAdminSession(1, 'SUPER_ADMIN')).accessToken,
  };

  return { app, prismaMock, state, tokens };
}

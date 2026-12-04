import { PrismaClient } from '@prisma/client';

/**
 * Idempotent M1 backfill for legacy AppUser.addressLine ('DK_META:' / 'USER_META:')
 * and googleId -> social_auth_accounts.
 * Never auto-approves unverified Dharmakarthas without an approved TempleMembership.
 */
export async function backfillLegacyUsers(prisma: PrismaClient) {
  await prisma.role.upsert({
    where: { code: 'DEVOTEE' },
    update: {},
    create: { code: 'DEVOTEE', name: 'Devotee', description: 'Standard devotee user role' },
  });
  await prisma.role.upsert({
    where: { code: 'DHARMA_KARTHA' },
    update: {},
    create: { code: 'DHARMA_KARTHA', name: 'Dharma Kartha', description: 'Temple trustee role' },
  });

  const devoteeRole = await prisma.role.findUniqueOrThrow({ where: { code: 'DEVOTEE' } });
  const dkRole = await prisma.role.findUniqueOrThrow({ where: { code: 'DHARMA_KARTHA' } });

  const users = await prisma.appUser.findMany({
    include: { templeMemberships: true },
  });

  const summary = {
    totalUsers: users.length,
    devoteeRolesEnsured: 0,
    dkRolesAssigned: 0,
    socialLinksMigrated: 0,
    ambiguousRecords: [] as Array<{ userId: number; reason: string }>,
  };

  for (const user of users) {
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: devoteeRole.id } },
      update: {},
      create: { userId: user.id, roleId: devoteeRole.id, status: 'ACTIVE', assignmentSource: 'BACKFILL' },
    });
    summary.devoteeRolesEnsured++;

    const rawAddr = (user.addressLine || '').trim();
    const hasApprovedTemple = user.templeMemberships.some((m) => m.status === 'APPROVED');
    const hasPendingTemple = user.templeMemberships.some((m) => m.status === 'PENDING');
    let isLegacyDk = false;

    if (rawAddr.startsWith('DK_META:') || rawAddr.startsWith('USER_META:')) {
      try {
        const jsonPart = rawAddr.replace(/^(DK_META:|USER_META:)/, '');
        const parsed = JSON.parse(jsonPart);
        if (String(parsed?.role || '').toUpperCase() === 'DHARMA_KARTHA' || rawAddr.startsWith('DK_META:')) {
          isLegacyDk = true;
        }
      } catch {
        summary.ambiguousRecords.push({ userId: user.id, reason: 'Malformed DK_META/USER_META JSON in addressLine' });
      }
    }

    if (isLegacyDk || hasApprovedTemple || hasPendingTemple) {
      const dkStatus = hasApprovedTemple ? 'APPROVED' : hasPendingTemple ? 'SUBMITTED' : 'DRAFT';
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: dkRole.id } },
        update: {},
        create: {
          userId: user.id,
          roleId: dkRole.id,
          status: hasApprovedTemple ? 'ACTIVE' : 'PENDING',
          assignmentSource: 'BACKFILL',
        },
      });
      await prisma.appUser.update({
        where: { id: user.id },
        data: { dharmaKarthaStatus: dkStatus },
      });
      summary.dkRolesAssigned++;
    }

    if (user.googleId) {
      await prisma.socialAuthAccount.upsert({
        where: { provider_providerSubject: { provider: 'GOOGLE', providerSubject: user.googleId } },
        update: { verifiedEmail: user.email || undefined },
        create: {
          userId: user.id,
          provider: 'GOOGLE',
          providerSubject: user.googleId,
          verifiedEmail: user.email || null,
        },
      });
      summary.socialLinksMigrated++;
    }
  }

  return summary;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  backfillLegacyUsers(prisma)
    .then((res) => {
      console.log('M1 Backfill Summary:', JSON.stringify(res, null, 2));
      return prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('M1 Backfill failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}

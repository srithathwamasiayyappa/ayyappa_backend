/**
 * Dry-Run Legacy Authentication & Identity Conflict Audit Script
 *
 * Purpose:
 *   Inspects existing AppUser records in read-only mode to detect:
 *   1. Duplicate normalized phone numbers (e.g., 9876543210 vs +919876543210)
 *   2. Duplicate lowercase email addresses
 *   3. Social accounts without a verified mobile number
 *   4. Mobile accounts without a configured password
 *   5. Legacy bcrypt password hashes ($2a$/$2b$/$2y$)
 *   6. Accounts with unknown verification status
 *
 * Usage (Staging / Maintenance Window ONLY — NEVER run blindly on production):
 *   npx ts-node apps/api/scripts/audit-legacy-auth-conflicts.ts
 */
import { PrismaClient } from '@prisma/client';
import { normalizeMobileNumber } from '../src/common/utils/phone.util';

async function main() {
  const prisma = new PrismaClient();
  try {
    const users = await prisma.appUser.findMany({
      where: { isDeleted: false },
      select: {
        id: true,
        phoneNumber: true,
        mobileVerified: true,
        email: true,
        emailVerified: true,
        googleId: true,
        appleId: true,
        passwordHash: true,
        passwordAlgo: true,
      },
    });

    const phoneGroups = new Map<string, number[]>();
    const emailGroups = new Map<string, number[]>();
    const socialWithoutPhone: number[] = [];
    const mobileWithoutPassword: number[] = [];
    const legacyBcryptUsers: number[] = [];
    const unverifiedLegacyPhones: number[] = [];

    for (const u of users) {
      if (u.phoneNumber) {
        try {
          const norm = normalizeMobileNumber(u.phoneNumber);
          const list = phoneGroups.get(norm.canonicalE164) || [];
          list.push(u.id);
          phoneGroups.set(norm.canonicalE164, list);
        } catch {
          // Malformed legacy phone
        }
        if (!u.mobileVerified) {
          unverifiedLegacyPhones.push(u.id);
        }
        if (!u.passwordHash) {
          mobileWithoutPassword.push(u.id);
        }
      } else if (u.googleId || u.appleId) {
        socialWithoutPhone.push(u.id);
      }

      if (u.email) {
        const clean = u.email.trim().toLowerCase();
        const list = emailGroups.get(clean) || [];
        list.push(u.id);
        emailGroups.set(clean, list);
      }

      if (u.passwordHash && (!u.passwordAlgo || u.passwordAlgo === 'bcrypt' || u.passwordHash.startsWith('$2'))) {
        legacyBcryptUsers.push(u.id);
      }
    }

    const duplicatePhones = Array.from(phoneGroups.entries()).filter(([, ids]) => ids.length > 1);
    const duplicateEmails = Array.from(emailGroups.entries()).filter(([, ids]) => ids.length > 1);

    console.log(
      JSON.stringify(
        {
          totalActiveUsers: users.length,
          duplicateCanonicalPhones: duplicatePhones.length,
          duplicateEmails: duplicateEmails.length,
          socialAccountsWithoutPhone: socialWithoutPhone.length,
          mobileAccountsWithoutPassword: mobileWithoutPassword.length,
          legacyBcryptAccounts: legacyBcryptUsers.length,
          unverifiedLegacyPhoneAccounts: unverifiedLegacyPhones.length,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});

import { BadRequestException } from '@nestjs/common';

export interface NormalizedPhoneResult {
  canonicalE164: string;
  national10: string;
  variants: string[];
}

/**
 * Authoritative backend normalization of mobile numbers.
 * Supports Indian 10-digit / +91 / 91 / 0-prefixed numbers and E.164 international numbers.
 */
export function normalizeMobileNumber(rawInput: string): NormalizedPhoneResult {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new BadRequestException('Please enter a valid mobile number.');
  }

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^0-9]/g, '');

  if (!digits || digits.length < 10 || digits.length > 15) {
    throw new BadRequestException('Please enter a valid mobile number.');
  }

  // Indian 10-digit mobile number: starts with 6-9
  if (!hasPlus && digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    const canonical = `+91${digits}`;
    return {
      canonicalE164: canonical,
      national10: digits,
      variants: [canonical, digits, `91${digits}`],
    };
  }

  // Indian 0-prefixed 11-digit mobile number: 0[6-9]XXXXXXXXX
  if (!hasPlus && digits.length === 11 && /^0[6-9]\d{9}$/.test(digits)) {
    const nat10 = digits.slice(1);
    const canonical = `+91${nat10}`;
    return {
      canonicalE164: canonical,
      national10: nat10,
      variants: [canonical, nat10, `91${nat10}`],
    };
  }

  // Indian 91-prefixed 12-digit mobile number: 91[6-9]XXXXXXXXX
  if (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits)) {
    const nat10 = digits.slice(2);
    const canonical = `+91${nat10}`;
    return {
      canonicalE164: canonical,
      national10: nat10,
      variants: [canonical, nat10, `91${nat10}`],
    };
  }

  // General E.164 international format (+ followed by 8-15 digits, non-zero start)
  if (hasPlus && /^[1-9]\d{7,14}$/.test(digits)) {
    const canonical = `+${digits}`;
    return {
      canonicalE164: canonical,
      national10: digits.slice(-10),
      variants: Array.from(new Set([canonical, digits])),
    };
  }

  throw new BadRequestException('Please enter a valid mobile number with country code (e.g. +91 9876543210).');
}

export function getPhoneLookupVariants(rawInput: string): string[] {
  try {
    return normalizeMobileNumber(rawInput).variants;
  } catch {
    const digits = String(rawInput || '').replace(/[^0-9]/g, '');
    if (digits.length >= 10) {
      const nat10 = digits.slice(-10);
      return Array.from(new Set([`+91${nat10}`, nat10, `91${nat10}`, String(rawInput || '').trim()]));
    }
    return [String(rawInput || '').trim()].filter(Boolean);
  }
}

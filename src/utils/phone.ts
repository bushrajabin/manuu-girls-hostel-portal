export function sanitizeIndianPhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  if (digits.length > 10 && digits.startsWith('0')) {
    return digits.slice(1, 11);
  }
  return digits.slice(0, 10);
}

export function isValidIndianPhoneDigits(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits);
}

export function formatIndianPhoneE164(digits: string): string {
  const clean = sanitizeIndianPhoneDigits(digits);
  return clean ? `+91${clean}` : '';
}

export function getPhoneValidationHint(digits: string): {
  valid: boolean;
  message: string;
} | null {
  if (!digits) return null;
  if (!/^[6-9]/.test(digits)) {
    return { valid: false, message: 'Must start with 6, 7, 8, or 9 (+91)' };
  }
  if (digits.length < 10) {
    return { valid: false, message: `Enter 10 digits (${digits.length}/10)` };
  }
  return { valid: true, message: `Verified +91 ${digits}` };
}
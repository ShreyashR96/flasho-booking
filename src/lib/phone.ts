/**
 * Normalize Indian phone numbers so "+91 98201 11223", "09820111223", and "98201-11223"
 * all map to "9820111223" for duplicate detection.
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidPhone(raw: string): boolean {
  const norm = normalizePhone(raw);
  return norm.length >= 10 && norm.length <= 15;
}

/**
 * Format phone number for wa.me links (Indian 10-digit numbers prefixed with 91).
 */
export function toWhatsAppPhone(raw: string): string {
  const norm = normalizePhone(raw);
  if (norm.length === 10) return `91${norm}`;
  return norm;
}

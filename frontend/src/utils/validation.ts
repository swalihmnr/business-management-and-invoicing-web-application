/**
 * Shared frontend validation helpers.
 * Mirrors backend Zod rules to provide instant, consistent client-side feedback.
 */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_REGEX = /^[+\d\s\-()]{7,20}$/;
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const SKU_REGEX = /^[A-Za-z0-9\-_]{2,100}$/;

export function isNonEmpty(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isMeaningfulName(value: string | null | undefined, min = 2): boolean {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  return s.length >= min && /[a-zA-Z]/.test(s);
}

export function isValidSku(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  return SKU_REGEX.test(value.trim());
}

export function isValidEmail(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return true; // optional unless checked with isNonEmpty
  return EMAIL_REGEX.test(value.trim());
}

export function isValidPhone(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return true;
  return PHONE_REGEX.test(value.trim());
}

export function isValidGstin(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return true;
  return GSTIN_REGEX.test(value.trim().toUpperCase());
}

export function parseFlexibleDate(value: string | null | undefined): Date | null {
  if (!value || !value.trim()) return null;
  const s = value.trim();
  // Support DD-MM-YYYY or DD/MM/YYYY
  const ddmmyyyy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (ddmmyyyy) {
    const [, dd, mm, yyyy] = ddmmyyyy;
    const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
    if (d.getFullYear() === Number(yyyy) && d.getMonth() === Number(mm) - 1 && d.getDate() === Number(dd)) {
      return d;
    }
    return null;
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

export function isValidDateStr(value: string | null | undefined): boolean {
  return parseFlexibleDate(value) !== null;
}

export function isDateOnOrAfter(later: string | null | undefined, earlier: string | null | undefined): boolean {
  if (!later || !earlier) return true;
  const d1 = parseFlexibleDate(later);
  const d2 = parseFlexibleDate(earlier);
  if (!d1 || !d2) return false;
  return d1.getTime() >= d2.getTime();
}

export function isFiniteNonNegative(n: number): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}


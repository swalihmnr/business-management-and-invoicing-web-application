import { z } from 'zod';

/** Required non-empty string with whitespace trimmed */
export const trimmedString = (min: number, max: number, label = 'Field') =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} character(s)`)
    .max(max, `${label} must be at most ${max} characters`);

/** Name for person, company, product, or category — must contain at least one letter */
export const meaningfulName = (min: number, max: number, label = 'Name') =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .refine((s) => /[a-zA-Z]/.test(s), { message: `${label} must contain letters (cannot be only numbers or symbols)` });

/** Product SKU — alphanumeric, dashes, underscores */
export const skuString = () =>
  z
    .string()
    .trim()
    .min(2, 'SKU must be at least 2 characters')
    .max(100, 'SKU must be at most 100 characters')
    .regex(/^[A-Za-z0-9\-_]+$/, 'SKU may only contain letters, numbers, hyphens, and underscores');

/** Optional string that trims whitespace and normalizes empty strings to null */
export const optionalTrimmedString = (max: number) =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null) return null;
      const s = String(val).trim();
      return s === '' ? null : s;
    },
    z.string().max(max).nullable().optional()
  );

/** Optional email that normalizes empty strings to null */
export const optionalEmail = () =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null) return null;
      const s = String(val).trim();
      return s === '' ? null : s;
    },
    z.string().email('Invalid email address').max(200).nullable().optional()
  );

/** Optional phone number allowing digits, +, spaces, hyphens, parentheses (6–20 chars) */
export const optionalPhone = () =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null) return null;
      const s = String(val).trim();
      return s === '' ? null : s;
    },
    z
      .string()
      .max(30)
      .regex(/^[+\d\s\-()]{6,20}$/, 'Invalid phone number format')
      .nullable()
      .optional()
  );

/** Valid date string — accepts ISO (YYYY-MM-DD), DD-MM-YYYY, or DD/MM/YYYY */
export const validDateString = (label = 'Date') =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine(
      (s) => {
        // Accept DD-MM-YYYY or DD/MM/YYYY
        const ddmmyyyy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
        if (ddmmyyyy) {
          const d = new Date(Number(ddmmyyyy[3]), Number(ddmmyyyy[2]) - 1, Number(ddmmyyyy[1]));
          return !isNaN(d.getTime()) && d.getDate() === Number(ddmmyyyy[1]);
        }
        return !Number.isNaN(Date.parse(s));
      },
      { message: `${label} is not a valid date` }
    );

/** Optional valid date string (normalizes empty string to null) */
export const optionalDateString = (label = 'Date') =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null) return null;
      const s = String(val).trim();
      return s === '' ? null : s;
    },
    z
      .string()
      .refine(
        (s) => {
          const ddmmyyyy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
          if (ddmmyyyy) {
            const d = new Date(Number(ddmmyyyy[3]), Number(ddmmyyyy[2]) - 1, Number(ddmmyyyy[1]));
            return !isNaN(d.getTime()) && d.getDate() === Number(ddmmyyyy[1]);
          }
          return !Number.isNaN(Date.parse(s));
        },
        { message: `${label} is not a valid date` }
      )
      .nullable()
      .optional()
  );

/** Finite non-negative currency/numeric value within Decimal(12,2) bounds */
export const finiteMoney = (max = 999_999_999.99) =>
  z.coerce.number().finite('Must be a valid number').min(0, 'Cannot be negative').max(max, `Cannot exceed ${max}`);

/** Strictly positive currency value (> 0) */
export const positiveMoney = (label = 'Amount', max = 999_999_999.99) =>
  z.coerce.number().finite('Must be a valid number').positive(`${label} must be greater than zero`).max(max, `Cannot exceed ${max}`);

/** Percentage 0–100 */
export const percentageNumber = () =>
  z.coerce.number().finite('Must be a valid number').min(0, 'Cannot be negative').max(100, 'Cannot exceed 100%');


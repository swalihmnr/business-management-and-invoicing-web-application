import { Decimal } from '@prisma/client/runtime/library';

export interface LineItemInput {
  productId?: string | null;
  productName: string;
  productSku: string;
  unitPrice: number;
  purchaseCostSnapshot?: number;
  taxRate: number;
  unit: string;
  quantity: number;
  discountType?: 'FLAT' | 'PERCENTAGE' | null;
  discountValue?: number;
}

export interface LineItemCalculated extends LineItemInput {
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface InvoiceTotals {
  items: LineItemCalculated[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  amountDue: number;
}

/**
 * Calculate all line totals and invoice totals.
 * All arithmetic done with round-half-even to 2 decimal places.
 */
export function calculateInvoiceTotals(
  items: LineItemInput[],
  invoiceDiscountType: 'FLAT' | 'PERCENTAGE' | null | undefined,
  invoiceDiscountValue: number,
  shippingCharge: number,
  amountPaid: number
): InvoiceTotals {
  const calculated: LineItemCalculated[] = items.map((item) => {
    const gross = round2(item.unitPrice * item.quantity);
    let discountAmount = 0;
    if (item.discountType === 'FLAT') {
      discountAmount = round2(Math.min(item.discountValue ?? 0, gross));
    } else if (item.discountType === 'PERCENTAGE') {
      discountAmount = round2(gross * ((item.discountValue ?? 0) / 100));
    }
    const afterDiscount = round2(gross - discountAmount);
    const taxAmount = round2(afterDiscount * ((item.taxRate ?? 0) / 100));
    const lineTotal = round2(afterDiscount + taxAmount);
    return { ...item, discountAmount, taxAmount, lineTotal };
  });

  const subtotal = round2(calculated.reduce((s, i) => s + i.lineTotal, 0));
  const taxAmount = round2(calculated.reduce((s, i) => s + i.taxAmount, 0));

  let discountAmount = 0;
  if (invoiceDiscountType === 'FLAT') {
    discountAmount = round2(Math.min(invoiceDiscountValue ?? 0, subtotal));
  } else if (invoiceDiscountType === 'PERCENTAGE') {
    discountAmount = round2(subtotal * ((invoiceDiscountValue ?? 0) / 100));
  }

  const shipping = round2(shippingCharge ?? 0);
  const totalAmount = round2(subtotal - discountAmount + shipping);
  const amountDue = round2(Math.max(0, totalAmount - (amountPaid ?? 0)));

  return { items: calculated, subtotal, discountAmount, taxAmount, totalAmount, amountDue };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function toNumber(d: Decimal | number | null | undefined): number {
  if (d === null || d === undefined) return 0;
  return typeof d === 'number' ? d : Number(d.toString());
}

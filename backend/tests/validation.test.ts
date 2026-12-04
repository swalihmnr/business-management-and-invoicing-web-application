import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  trimmedString,
  meaningfulName,
  skuString,
  optionalTrimmedString,
  optionalEmail,
  optionalPhone,
  validDateString,
  optionalDateString,
  finiteMoney,
  positiveMoney,
  percentageNumber,
} from '../src/utils/validation';
import { calculateInvoiceTotals } from '../src/utils/calculations';

describe('Shared Zod Validation Utilities', () => {
  it('trimmedString rejects whitespace-only strings and trims valid input', () => {
    const schema = trimmedString(2, 50, 'Name');
    assert.equal(schema.safeParse('   ').success, false);
    assert.equal(schema.safeParse(' a ').success, false);
    const ok = schema.safeParse('  Broiler Chicken  ');
    assert.equal(ok.success, true);
    if (ok.success) assert.equal(ok.data, 'Broiler Chicken');
  });

  it('optionalEmail normalizes empty string to null and rejects malformed emails', () => {
    const schema = optionalEmail();
    const empty = schema.safeParse('');
    assert.equal(empty.success, true);
    if (empty.success) assert.equal(empty.data, null);

    const spaces = schema.safeParse('   ');
    assert.equal(spaces.success, true);
    if (spaces.success) assert.equal(spaces.data, null);

    assert.equal(schema.safeParse('not-an-email').success, false);
    assert.equal(schema.safeParse('billing@acme.com').success, true);
  });

  it('optionalPhone accepts valid formats and rejects letters', () => {
    const schema = optionalPhone();
    assert.equal(schema.safeParse('').success, true);
    assert.equal(schema.safeParse('+91 98471 23456').success, true);
    assert.equal(schema.safeParse('abc-123').success, false);
  });

  it('validDateString and optionalDateString reject malformed dates', () => {
    const req = validDateString('Invoice date');
    assert.equal(req.safeParse('not-a-date').success, false);
    assert.equal(req.safeParse('2026-11-27').success, true);

    const opt = optionalDateString('Due date');
    const empty = opt.safeParse('');
    assert.equal(empty.success, true);
    if (empty.success) assert.equal(empty.data, null);
    assert.equal(opt.safeParse('invalid').success, false);
  });

  it('finiteMoney rejects negative numbers, NaN, and Infinity', () => {
    const schema = finiteMoney();
    assert.equal(schema.safeParse(-1).success, false);
    assert.equal(schema.safeParse(Infinity).success, false);
    assert.equal(schema.safeParse('abc').success, false);
    assert.equal(schema.safeParse(250.75).success, true);
  });

  it('percentageNumber enforces 0..100 bounds', () => {
    const schema = percentageNumber();
    assert.equal(schema.safeParse(-5).success, false);
    assert.equal(schema.safeParse(105).success, false);
    assert.equal(schema.safeParse(18).success, true);
  });

  it('optionalTrimmedString normalizes blank strings to null', () => {
    const schema = optionalTrimmedString(100);
    const blank = schema.safeParse('   ');
    assert.equal(blank.success, true);
    if (blank.success) assert.equal(blank.data, null);
  });

  it('meaningfulName rejects numeric-only names like 2323232', () => {
    const schema = meaningfulName(2, 100, 'Customer name');
    assert.equal(schema.safeParse('2323232').success, false);
    assert.equal(schema.safeParse('   123 ').success, false);
    assert.equal(schema.safeParse('Muhammed Swalih').success, true);
  });

  it('skuString and positiveMoney enforce strict product rules', () => {
    assert.equal(skuString().safeParse('bad sku!').success, false);
    assert.equal(skuString().safeParse('CHK-001').success, true);
    assert.equal(positiveMoney('Selling price').safeParse(0).success, false);
    assert.equal(positiveMoney('Selling price').safeParse(120).success, true);
  });
});

describe('Invoice Calculations', () => {
  it('computes line totals, GST, discount, shipping, and balance accurately', () => {
    const res = calculateInvoiceTotals(
      [
        {
          productName: 'Chicken Breast',
          productSku: 'CHK-01',
          unitPrice: 200,
          taxRate: 5,
          unit: 'kg',
          quantity: 3,
          discountType: 'PERCENTAGE',
          discountValue: 10,
        },
      ],
      'FLAT',
      20,
      30,
      100
    );

    // gross = 600, 10% disc = 60, afterDiscount = 540, 5% tax = 27, lineTotal = 567
    assert.equal(res.subtotal, 567);
    assert.equal(res.taxAmount, 27);
    assert.equal(res.discountAmount, 20);
    // totalAmount = 567 - 20 + 30 = 577
    assert.equal(res.totalAmount, 577);
    assert.equal(res.amountDue, 477);
  });
});


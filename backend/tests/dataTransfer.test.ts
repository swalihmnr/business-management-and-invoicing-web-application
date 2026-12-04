import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/config/database';
import {
  buildAutoColumnMapping,
  detectEntityTypeFromHeaders,
  formatCsv,
  parseFlexibleCsv,
  parseFlexibleDate,
  parseFlexibleMoney,
} from '../src/utils/csvTransfer';
import { analyzeAndPreviewImport } from '../src/modules/data-transfer/data-transfer.service';

describe('CSV & Third-Party Data Transfer Utilities', () => {
  it('parses UTF-8 BOM semicolon-delimited products CSV cleanly', () => {
    const sample =
      '\uFEFFCode;Name;Description;Category;Units;Price;Price2;TaxRate;Stock;Cost;\n' +
      ';LC 168;;;;245;;0;70;;\n' +
      '027;NOTICE DOUBLE SIDE A4 SINGLE COLOUR ;;Service;;1500;1150;0;;;\n' +
      '003;PMG 2481;;Glass;;110;;0;11;46.35;\n';

    const parsed = parseFlexibleCsv(sample);
    assert.equal(parsed.delimiter, ';');
    assert.deepEqual(parsed.headers, [
      'Code',
      'Name',
      'Description',
      'Category',
      'Units',
      'Price',
      'Price2',
      'TaxRate',
      'Stock',
      'Cost',
    ]);
    assert.equal(detectEntityTypeFromHeaders(parsed.headers), 'products');
    assert.equal(parsed.records.length, 3);
    assert.equal(parsed.records[0].values.Code, '');
    assert.equal(parsed.records[0].values.Name, 'LC 168');
    assert.equal(parsed.records[1].values.Price2, '1150');
    assert.equal(parsed.records[2].values.Cost, '46.35');
  });

  it('repairs broken unquoted multiline address rows in third-party Customers CSV', () => {
    const sample =
      '\uFEFFName;Tax Number;Address;Town;State;Post Code;Country;Phone;Mobile;Email;Note;\n' +
      'IQRA STUDY CENTER ;;THILAK NAGAR \nSKIMVB REG NO: 8879\n;;;;;;;;\n' +
      'MADRASATHUL AZEEZIYYA;;DC HALLI\nSKIMVB REG NO: 9700;;;;;;;;\n' +
      'RETRACE;;;;KERALA;;INDIA;;;;\n' +
      'UNAIS MALAPPURAM;;;;;;;;9526552778;;\n';

    const parsed = parseFlexibleCsv(sample);
    assert.equal(detectEntityTypeFromHeaders(parsed.headers), 'customers');
    assert.equal(parsed.repairedMultilineRows, 2);
    assert.equal(parsed.records.length, 4);
    assert.equal(parsed.records[0].values.Name, 'IQRA STUDY CENTER');
    assert.match(parsed.records[0].values.Address, /THILAK NAGAR/);
    assert.match(parsed.records[0].values.Address, /SKIMVB REG NO: 8879/);
    assert.equal(parsed.records[1].values.Name, 'MADRASATHUL AZEEZIYYA');
    assert.match(parsed.records[1].values.Address, /DC HALLI/);
    assert.equal(parsed.records[2].values.State, 'KERALA');
    assert.equal(parsed.records[2].values.Country, 'INDIA');
    assert.equal(parsed.records[3].values.Mobile, '9526552778');
  });

  it('parses Indian comma money formatting and DD-MM-YYYY invoice dates', () => {
    assert.equal(parseFlexibleMoney('1,22,050.00'), 122050);
    assert.equal(parseFlexibleMoney('1,63,700.00'), 163700);
    assert.equal(parseFlexibleMoney('₹ 4,544.50'), 4544.5);
    assert.equal(parseFlexibleMoney(''), null);

    const d = parseFlexibleDate('26-08-2025');
    assert.ok(d);
    assert.equal(d!.getUTCFullYear(), 2025);
    assert.equal(d!.getUTCMonth(), 7);
    assert.equal(d!.getUTCDate(), 26);
    assert.equal(parseFlexibleDate('31-02-2025'), null);
  });

  it('generates UTF-8 BOM CSV exports preserving quotes and trailing delimiter option', () => {
    const csv = formatCsv(
      ['Code', 'Name', 'Price'],
      [
        ['001', 'LC 168', 170],
        ['002', 'Frame "Special"; Gold', 450],
      ],
      { delimiter: ';', includeBom: true, trailingDelimiter: true }
    );
    assert.ok(csv.startsWith('\uFEFFCode;Name;Price;'));
    assert.ok(csv.includes('"Frame ""Special""; Gold"'));

    const reparsed = parseFlexibleCsv(csv);
    assert.equal(reparsed.records.length, 2);
    assert.equal(reparsed.records[1].values.Name, 'Frame "Special"; Gold');
  });
});

describe('Import Dry-Run Preview — Products & Invoices Conflict Handling', () => {
  const origProductFindMany = prisma.product.findMany;
  const origCategoryFindMany = prisma.category.findMany;
  const origCustomerFindMany = prisma.customer.findMany;
  const origInvoiceFindMany = prisma.invoice.findMany;

  afterEach(() => {
    (prisma.product as any).findMany = origProductFindMany;
    (prisma.category as any).findMany = origCategoryFindMany;
    (prisma.customer as any).findMany = origCustomerFindMany;
    (prisma.invoice as any).findMany = origInvoiceFindMany;
  });

  it('handles blank SKUs, duplicate codes with different names, services, and category discovery', async () => {
    (prisma.product as any).findMany = async () => [];
    (prisma.category as any).findMany = async () => [{ id: 'cat-1', name: 'Wood' }];

    const csvText =
      '\uFEFFCode;Name;Description;Category;Units;Price;Price2;TaxRate;Stock;Cost;\n' +
      ';LC 168;;;;245;;0;70;;\n' +
      '041;WHITE 001;;Wood;;200;;0;12;90;\n' +
      '041;TROPY 1031 (L);;Wood;;400;;0;8;200;\n' +
      '021;POSTER DESIGN;;Service;;;;0;;;\n' +
      '027;NOTICE DOUBLE SIDE A4 SINGLE COLOUR ;;Service;;1500;1150;0;;;\n';

    const preview = await analyzeAndPreviewImport('biz-1', {
      entityType: 'auto',
      csvText,
      options: { duplicateProductStrategy: 'smart' },
    });

    assert.equal(preview.entityType, 'products');
    assert.equal(preview.summary.errorCount, 0);
    assert.equal(preview.summary.willCreate, 4);
    assert.equal(preview.summary.willRenameSku, 1);
    assert.deepEqual(preview.summary.categoriesToCreate, ['Service']);
    assert.equal((preview.rows[0].normalized as any).sku, 'IMP-0001');
    assert.equal((preview.rows[2].normalized as any).sku, '041-2');
    assert.equal((preview.rows[3].normalized as any).sellingPrice, 0);
    assert.match((preview.rows[4].normalized as any).description, /Alt Price: 1150/);
  });

  it('matches imported invoices to existing customer prefixes and parses Indian totals', async () => {
    (prisma.invoice as any).findMany = async () => [{ id: 'inv-1', invoiceNumber: '00001' }];
    (prisma.customer as any).findMany = async () => [
      { id: 'c-1', name: 'IQRA STUDY CENTER' },
      { id: 'c-2', name: 'THALAMUNDA' },
    ];

    const csvText =
      '\uFEFFInvoice Date;Invoice Number;Invoice Total;Billing Address;Shipping Address;\n' +
      '26-08-2025;00001;480.00;THALAMUNDA ;;\n' +
      '27-08-2025;00016;1,22,050.00;IQRA STUDY CENTER  THILAK NAGAR  SKIMVB REG NO: 8879  ;;\n' +
      '28-08-2025;00017;4,300.00;NEW COLLEGE KERALA;;\n';

    const preview = await analyzeAndPreviewImport('biz-1', {
      entityType: 'auto',
      csvText,
      options: { duplicateInvoiceStrategy: 'skip', defaultInvoiceStatus: 'PAID' },
    });

    assert.equal(preview.entityType, 'invoices');
    assert.equal(preview.summary.willSkip, 1);
    assert.equal(preview.summary.willCreate, 2);
    assert.equal((preview.rows[1].normalized as any).totalAmount, 122050);
    assert.equal((preview.rows[1].normalized as any).matchedCustomerId, 'c-1');
    assert.equal((preview.rows[2].normalized as any).willCreateCustomer, true);
    assert.deepEqual(preview.summary.customersToCreate, ['NEW COLLEGE KERALA']);
    assert.ok(buildAutoColumnMapping(preview.headers).invoiceTotal);
  });
});


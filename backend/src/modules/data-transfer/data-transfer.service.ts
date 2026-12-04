import type { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { ApiError } from '../../utils/ApiError';
import { auditLog } from '../../utils/auditLog';
import { evaluateLocalLicenseEntitlement } from '../../services/entitlement.service';
import {
  buildAutoColumnMapping,
  detectEntityTypeFromHeaders,
  formatCsv,
  parseFlexibleCsv,
  parseFlexibleDate,
  parseFlexibleMoney,
  sanitizeSku,
  type CsvDelimiter,
  type ImportEntityType,
} from '../../utils/csvTransfer';
import type { Request } from 'express';

export type ProductDuplicateStrategy = 'smart' | 'auto_suffix' | 'update' | 'skip';
export type CustomerDuplicateStrategy = 'skip' | 'update';
export type InvoiceDuplicateStrategy = 'skip' | 'auto_suffix';
export type ExportFormat = 'csv' | 'json';
export type CsvPreset = 'bizinvoice_full' | 'external_compatible';

export interface ImportOptions {
  duplicateProductStrategy?: ProductDuplicateStrategy;
  duplicateCustomerStrategy?: CustomerDuplicateStrategy;
  duplicateInvoiceStrategy?: InvoiceDuplicateStrategy;
  defaultInvoiceStatus?: 'PAID' | 'ISSUED';
  autoCreateCategories?: boolean;
  autoCreateCustomers?: boolean;
  updateInventoryCounter?: boolean;
}

export interface ImportRequestInput {
  entityType?: ImportEntityType | 'auto';
  csvText: string;
  delimiter?: CsvDelimiter | 'auto';
  columnMapping?: Record<string, string>;
  options?: ImportOptions;
}

export interface PreviewRowItem {
  rowNumber: number;
  action: 'create' | 'update' | 'rename_sku' | 'skip' | 'error';
  reason?: string;
  warnings: string[];
  normalized: Record<string, unknown>;
}

export interface ImportPreviewResult {
  entityType: ImportEntityType;
  detectedEntityType: ImportEntityType;
  delimiter: CsvDelimiter;
  headers: string[];
  columnMapping: Record<string, string>;
  repairedMultilineRows: number;
  totalRows: number;
  summary: {
    willCreate: number;
    willUpdate: number;
    willRenameSku: number;
    willSkip: number;
    errorCount: number;
    warningCount: number;
    categoriesToCreate: string[];
    customersToCreate: string[];
  };
  rows: PreviewRowItem[];
}

interface NormalizedProductRow {
  rowNumber: number;
  name: string;
  sku: string;
  originalSku: string;
  description: string | null;
  categoryName: string | null;
  unit: string;
  sellingPrice: number;
  purchasePrice: number | null;
  taxRate: number;
  stockQuantity: number;
  lowStockThreshold: number;
  warnings: string[];
}

interface NormalizedCustomerRow {
  rowNumber: number;
  name: string;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  taxNumber: string | null;
  notes: string | null;
  warnings: string[];
}

interface NormalizedInvoiceRow {
  rowNumber: number;
  invoiceDate: Date;
  invoiceDateDisplay: string;
  invoiceNumber: string;
  totalAmount: number;
  billingLabel: string;
  matchedCustomerId: string | null;
  matchedCustomerName: string;
  willCreateCustomer: boolean;
  shippingAddress: string | null;
  status: 'PAID' | 'ISSUED';
  warnings: string[];
}

const DEFAULT_OPTS: Required<ImportOptions> = {
  duplicateProductStrategy: 'smart',
  duplicateCustomerStrategy: 'skip',
  duplicateInvoiceStrategy: 'skip',
  defaultInvoiceStatus: 'PAID',
  autoCreateCategories: true,
  autoCreateCustomers: true,
  updateInventoryCounter: true,
};

function getField(
  values: Record<string, string>,
  mapping: Record<string, string>,
  canonicalKey: string
): string {
  const mappedHeader = mapping[canonicalKey];
  if (mappedHeader && Object.prototype.hasOwnProperty.call(values, mappedHeader)) {
    return (values[mappedHeader] ?? '').trim();
  }
  return '';
}

function normalizePhoneField(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  return cleaned.slice(0, 30);
}

function normalizeEmailField(raw: string): { email: string | null; warning?: string } {
  const cleaned = raw.trim();
  if (!cleaned) return { email: null };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned) && cleaned.length <= 200) {
    return { email: cleaned };
  }
  return { email: null, warning: `Ignored invalid email "${cleaned}"` };
}

function generateNextUniqueSku(baseSku: string, usedSkusLower: Set<string>): string {
  let suffix = 2;
  let candidate = `${baseSku.slice(0, 80)}-${suffix}`;
  while (usedSkusLower.has(candidate.toLowerCase())) {
    suffix++;
    candidate = `${baseSku.slice(0, 80)}-${suffix}`;
  }
  return candidate;
}

function allocateUnusedGeneratedSku(usedSkusLower: Set<string>, seedIndex: number): string {
  let idx = seedIndex;
  let candidate = `IMP-${String(idx).padStart(4, '0')}`;
  while (usedSkusLower.has(candidate.toLowerCase())) {
    idx++;
    candidate = `IMP-${String(idx).padStart(4, '0')}`;
  }
  return candidate;
}

function matchCustomerNameForInvoice(
  billingLabel: string,
  existingCustomers: Array<{ id: string; name: string }>
): { id: string; name: string } | null {
  const normalizedLabel = billingLabel.replace(/\s+/g, ' ').trim();
  if (!normalizedLabel) return null;
  const labelLower = normalizedLabel.toLowerCase();

  // 1. Exact case-insensitive match
  const exact = existingCustomers.find(
    (c) => c.name.replace(/\s+/g, ' ').trim().toLowerCase() === labelLower
  );
  if (exact) return exact;

  // 2. Longest prefix match when billing address embeds customer name + location/reg info
  // e.g. "IQRA STUDY CENTER THILAK NAGAR SKIMVB REG NO: 8879" matches "IQRA STUDY CENTER"
  const sortedByLength = [...existingCustomers].sort((a, b) => b.name.length - a.name.length);
  for (const c of sortedByLength) {
    const cname = c.name.replace(/\s+/g, ' ').trim().toLowerCase();
    if (cname.length < 3) continue;
    if (labelLower.startsWith(`${cname} `) || labelLower.startsWith(`${cname},`) || labelLower.startsWith(`${cname}\n`)) {
      return c;
    }
  }

  return null;
}

function formatUtcDateDisplay(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export async function analyzeAndPreviewImport(
  businessId: string,
  input: ImportRequestInput
): Promise<ImportPreviewResult> {
  if (!input.csvText || !input.csvText.trim()) {
    throw ApiError.badRequest('CSV content is empty');
  }

  const preferredDelimiter =
    input.delimiter && input.delimiter !== 'auto' ? input.delimiter : undefined;
  const parsed = parseFlexibleCsv(input.csvText, preferredDelimiter);
  if (parsed.headers.length === 0) {
    throw ApiError.badRequest('Could not detect any column headers in CSV');
  }

  const detectedEntityType = detectEntityTypeFromHeaders(parsed.headers);
  const entityType: ImportEntityType =
    input.entityType && input.entityType !== 'auto' ? input.entityType : detectedEntityType;

  const autoMap = buildAutoColumnMapping(parsed.headers);
  const columnMapping = { ...autoMap, ...(input.columnMapping ?? {}) };
  const opts: Required<ImportOptions> = { ...DEFAULT_OPTS, ...(input.options ?? {}) };

  const previewRows: PreviewRowItem[] = [];
  const categoriesToCreate = new Set<string>();
  const customersToCreate = new Set<string>();
  let willCreate = 0;
  let willUpdate = 0;
  let willRenameSku = 0;
  let willSkip = 0;
  let errorCount = 0;
  let warningCount = 0;

  if (entityType === 'products') {
    const [existingProducts, existingCategories] = await Promise.all([
      prisma.product.findMany({
        where: { businessId, deletedAt: null },
        select: { id: true, sku: true, name: true },
      }),
      prisma.category.findMany({
        where: { businessId, isActive: true },
        select: { id: true, name: true },
      }),
    ]);

    const existingCatNamesLower = new Set(existingCategories.map((c) => c.name.trim().toLowerCase()));
    const dbSkuMap = new Map<string, { id: string; sku: string; name: string }>();
    const usedSkusLower = new Set<string>();
    for (const p of existingProducts) {
      dbSkuMap.set(p.sku.toLowerCase(), p);
      usedSkusLower.add(p.sku.toLowerCase());
    }
    const batchSkuNames = new Map<string, string>();
    let autoSeq = 1;

    for (const rec of parsed.records) {
      const warnings: string[] = [];
      const rawName = getField(rec.values, columnMapping, 'name').replace(/\s+/g, ' ').trim();
      const rawCode = getField(rec.values, columnMapping, 'code').trim();
      const rawDesc = getField(rec.values, columnMapping, 'description').trim();
      const rawCategory = getField(rec.values, columnMapping, 'category').replace(/\s+/g, ' ').trim();
      const rawUnit = getField(rec.values, columnMapping, 'units').trim() || 'pcs';
      const rawPrice = getField(rec.values, columnMapping, 'price');
      const rawPrice2 = getField(rec.values, columnMapping, 'price2');
      const rawTax = getField(rec.values, columnMapping, 'taxRate');
      const rawStock = getField(rec.values, columnMapping, 'stock');
      const rawCost = getField(rec.values, columnMapping, 'cost');

      if (!rawName || !/[a-zA-Z0-9]/.test(rawName)) {
        errorCount++;
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: 'error',
          reason: 'Missing product name',
          warnings: [],
          normalized: { rawName, rawCode },
        });
        continue;
      }

      const parsedPrice = parseFlexibleMoney(rawPrice);
      const sellingPrice = parsedPrice !== null && parsedPrice >= 0 ? parsedPrice : 0;
      if (parsedPrice === null && rawPrice !== '') {
        warnings.push(`Invalid price "${rawPrice}", defaulted to 0`);
      } else if (parsedPrice !== null && parsedPrice < 0) {
        warnings.push(`Negative price (${parsedPrice}), clamped to 0`);
      }

      const parsedCost = parseFlexibleMoney(rawCost);
      let purchasePrice = parsedCost !== null && parsedCost >= 0 ? parsedCost : null;
      if (parsedCost !== null && parsedCost < 0) {
        warnings.push(`Negative cost (${parsedCost}) ignored`);
        purchasePrice = null;
      }

      const parsedTax = parseFlexibleMoney(rawTax);
      const taxRate = parsedTax !== null && parsedTax >= 0 && parsedTax <= 100 ? parsedTax : 0;

      const parsedStock = parseFlexibleMoney(rawStock);
      const stockQuantity = parsedStock !== null ? Math.max(0, Math.round(parsedStock)) : 0;
      if (parsedStock !== null && parsedStock < 0) {
        warnings.push(`Negative stock (${parsedStock}) clamped to 0`);
      }

      const parsedPrice2 = parseFlexibleMoney(rawPrice2);
      const descParts: string[] = [];
      if (rawDesc) descParts.push(rawDesc);
      if (parsedPrice2 !== null && parsedPrice2 > 0) descParts.push(`Alt Price: ${parsedPrice2}`);
      const description = descParts.length > 0 ? descParts.join(' | ').slice(0, 1000) : null;

      if (rawCategory && !existingCatNamesLower.has(rawCategory.toLowerCase())) {
        categoriesToCreate.add(rawCategory);
      }

      let candidateSku = rawCode
        ? sanitizeSku(rawCode, 'SKU', autoSeq++)
        : allocateUnusedGeneratedSku(usedSkusLower, autoSeq++);

      if (!rawCode) {
        warnings.push(`Empty Code auto-assigned as ${candidateSku}`);
      }

      const skuKey = candidateSku.toLowerCase();
      const existingDb = dbSkuMap.get(skuKey);
      const existingBatchName = batchSkuNames.get(skuKey);

      let action: PreviewRowItem['action'] = 'create';
      let reason: string | undefined;

      if (existingDb || existingBatchName) {
        const matchedName = existingDb?.name ?? existingBatchName ?? '';
        const sameName = matchedName.replace(/\s+/g, ' ').trim().toLowerCase() === rawName.toLowerCase();

        if (opts.duplicateProductStrategy === 'skip') {
          action = 'skip';
          reason = `Duplicate SKU "${candidateSku}" skipped`;
        } else if (opts.duplicateProductStrategy === 'update') {
          action = existingDb ? 'update' : 'rename_sku';
          if (!existingDb) {
            candidateSku = generateNextUniqueSku(candidateSku, usedSkusLower);
            warnings.push(`Duplicate SKU in CSV renamed to "${candidateSku}"`);
          } else {
            reason = `Updates existing "${existingDb.name}"`;
          }
        } else if (opts.duplicateProductStrategy === 'auto_suffix') {
          candidateSku = generateNextUniqueSku(candidateSku, usedSkusLower);
          action = 'rename_sku';
          reason = `Duplicate SKU renamed to "${candidateSku}"`;
          warnings.push(reason);
        } else {
          // smart strategy: update if exact SKU+name matches an existing DB product; otherwise auto-suffix SKU so nothing is lost
          if (existingDb && sameName && !existingBatchName) {
            action = 'update';
            reason = `Matches "${existingDb.name}" — updates price & stock`;
          } else {
            const oldSku = candidateSku;
            candidateSku = generateNextUniqueSku(oldSku, usedSkusLower);
            action = 'rename_sku';
            reason = `SKU "${oldSku}" used by "${matchedName}" -> assigned "${candidateSku}"`;
            warnings.push(reason);
          }
        }
      }

      if (action === 'create') willCreate++;
      else if (action === 'update') willUpdate++;
      else if (action === 'rename_sku') willRenameSku++;
      else if (action === 'skip') willSkip++;

      if (action !== 'skip') {
        usedSkusLower.add(candidateSku.toLowerCase());
        batchSkuNames.set(candidateSku.toLowerCase(), rawName);
      }
      warningCount += warnings.length;

      const normalized: NormalizedProductRow = {
        rowNumber: rec.rowNumber,
        name: rawName.slice(0, 200),
        sku: candidateSku,
        originalSku: rawCode,
        description,
        categoryName: rawCategory || null,
        unit: rawUnit.slice(0, 20),
        sellingPrice,
        purchasePrice,
        taxRate,
        stockQuantity,
        lowStockThreshold: 10,
        warnings,
      };

      previewRows.push({
        rowNumber: rec.rowNumber,
        action,
        reason,
        warnings,
        normalized: normalized as unknown as Record<string, unknown>,
      });
    }
  } else if (entityType === 'customers') {
    const existingCustomers = await prisma.customer.findMany({
      where: { businessId, deletedAt: null },
      select: { id: true, name: true },
    });
    const dbCustomerNames = new Set(
      existingCustomers.map((c) => c.name.replace(/\s+/g, ' ').trim().toLowerCase())
    );
    const batchCustomerNames = new Set<string>();

    for (const rec of parsed.records) {
      const warnings: string[] = [];
      const rawName = getField(rec.values, columnMapping, 'name').replace(/\s+/g, ' ').trim();
      if (!rawName || !/[a-zA-Z]/.test(rawName)) {
        errorCount++;
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: 'error',
          reason: 'Customer name must contain letters',
          warnings: [],
          normalized: { rawName },
        });
        continue;
      }

      const rawTax = getField(rec.values, columnMapping, 'taxNumber').trim();
      const rawAddr = getField(rec.values, columnMapping, 'address').trim();
      const rawTown = getField(rec.values, columnMapping, 'town').trim();
      const rawState = getField(rec.values, columnMapping, 'state').trim();
      const rawPost = getField(rec.values, columnMapping, 'postCode').trim();
      const rawCountry = getField(rec.values, columnMapping, 'country').trim();
      const rawPhone = normalizePhoneField(getField(rec.values, columnMapping, 'phone'));
      const rawMobile = normalizePhoneField(getField(rec.values, columnMapping, 'mobile'));
      const rawEmailRes = normalizeEmailField(getField(rec.values, columnMapping, 'email'));
      const rawNote = getField(rec.values, columnMapping, 'note').trim();

      if (rawEmailRes.warning) warnings.push(rawEmailRes.warning);

      const primaryPhone = rawPhone || rawMobile;
      const noteParts: string[] = [];
      if (rawNote) noteParts.push(rawNote);
      if (rawPhone && rawMobile && rawPhone !== rawMobile) {
        noteParts.push(`Mobile: ${rawMobile}`);
      }
      if (rawCountry) {
        noteParts.push(`Country: ${rawCountry}`);
      }

      const key = rawName.toLowerCase();
      const existsInDb = dbCustomerNames.has(key);
      const existsInBatch = batchCustomerNames.has(key);

      let action: PreviewRowItem['action'] = 'create';
      let reason: string | undefined;

      if (existsInBatch) {
        action = 'skip';
        reason = `Duplicate customer "${rawName}" inside file`;
      } else if (existsInDb) {
        if (opts.duplicateCustomerStrategy === 'update') {
          action = 'update';
          reason = `Updates existing customer "${rawName}"`;
        } else {
          action = 'skip';
          reason = `Already exists in BizInvoice`;
        }
      }

      if (action === 'create') willCreate++;
      else if (action === 'update') willUpdate++;
      else if (action === 'skip') willSkip++;

      batchCustomerNames.add(key);
      warningCount += warnings.length;

      const normalized: NormalizedCustomerRow = {
        rowNumber: rec.rowNumber,
        name: rawName.slice(0, 200),
        phone: primaryPhone,
        email: rawEmailRes.email,
        addressLine1: rawAddr ? rawAddr.replace(/\n+/g, ', ').slice(0, 300) : null,
        city: rawTown ? rawTown.slice(0, 100) : null,
        state: rawState ? rawState.slice(0, 100) : null,
        pincode: rawPost ? rawPost.slice(0, 20) : null,
        taxNumber: rawTax ? rawTax.slice(0, 50) : null,
        notes: noteParts.length > 0 ? noteParts.join(' | ').slice(0, 1000) : null,
        warnings,
      };

      previewRows.push({
        rowNumber: rec.rowNumber,
        action,
        reason,
        warnings,
        normalized: normalized as unknown as Record<string, unknown>,
      });
    }
  } else {
    // Invoices
    const [existingInvoices, existingCustomers] = await Promise.all([
      prisma.invoice.findMany({
        where: { businessId },
        select: { id: true, invoiceNumber: true },
      }),
      prisma.customer.findMany({
        where: { businessId, deletedAt: null },
        select: { id: true, name: true },
      }),
    ]);

    const usedInvoiceNumbers = new Set(existingInvoices.map((i) => i.invoiceNumber.trim().toLowerCase()));
    const knownCustomers = [...existingCustomers];

    for (const rec of parsed.records) {
      const warnings: string[] = [];
      const rawDate = getField(rec.values, columnMapping, 'invoiceDate');
      const rawInvNo = getField(rec.values, columnMapping, 'invoiceNumber').trim();
      const rawTotal = getField(rec.values, columnMapping, 'invoiceTotal');
      const rawBilling = getField(rec.values, columnMapping, 'billingAddress').replace(/\s+/g, ' ').trim();
      const rawShipping = getField(rec.values, columnMapping, 'shippingAddress').trim();

      const parsedDate = parseFlexibleDate(rawDate);
      if (!parsedDate) {
        errorCount++;
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: 'error',
          reason: `Invalid invoice date "${rawDate}"`,
          warnings: [],
          normalized: { rawDate, rawInvNo, rawTotal },
        });
        continue;
      }

      if (!rawInvNo) {
        errorCount++;
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: 'error',
          reason: 'Missing invoice number',
          warnings: [],
          normalized: { rawDate, rawTotal },
        });
        continue;
      }

      const parsedTotal = parseFlexibleMoney(rawTotal);
      if (parsedTotal === null || parsedTotal <= 0) {
        errorCount++;
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: 'error',
          reason: `Invalid invoice total "${rawTotal}"`,
          warnings: [],
          normalized: { rawInvNo, rawTotal },
        });
        continue;
      }

      const customerLabel = rawBilling || `Walk-in Customer (${rawInvNo})`;
      const matched = matchCustomerNameForInvoice(customerLabel, knownCustomers);
      const willCreateCustomer = !matched;

      if (!matched) {
        customersToCreate.add(customerLabel.slice(0, 200));
        knownCustomers.push({ id: `pending:${customerLabel}`, name: customerLabel.slice(0, 200) });
      } else if (matched.name.toLowerCase() !== customerLabel.toLowerCase()) {
        warnings.push(`Matched customer "${matched.name}" from "${customerLabel}"`);
      }

      let invoiceNumber = rawInvNo.slice(0, 50);
      let action: PreviewRowItem['action'] = 'create';
      let reason: string | undefined;

      if (usedInvoiceNumbers.has(invoiceNumber.toLowerCase())) {
        if (opts.duplicateInvoiceStrategy === 'auto_suffix') {
          let seq = 2;
          let nextNo = `${invoiceNumber}-${seq}`;
          while (usedInvoiceNumbers.has(nextNo.toLowerCase())) {
            seq++;
            nextNo = `${invoiceNumber}-${seq}`;
          }
          warnings.push(`Duplicate invoice #${invoiceNumber} renamed to #${nextNo}`);
          invoiceNumber = nextNo;
        } else {
          action = 'skip';
          reason = `Invoice #${invoiceNumber} already exists`;
        }
      }

      if (action === 'create') {
        willCreate++;
        usedInvoiceNumbers.add(invoiceNumber.toLowerCase());
      } else if (action === 'skip') {
        willSkip++;
      }

      warningCount += warnings.length;

      const normalized: NormalizedInvoiceRow = {
        rowNumber: rec.rowNumber,
        invoiceDate: parsedDate,
        invoiceDateDisplay: formatUtcDateDisplay(parsedDate),
        invoiceNumber,
        totalAmount: parsedTotal,
        billingLabel: customerLabel,
        matchedCustomerId: matched && !matched.id.startsWith('pending:') ? matched.id : null,
        matchedCustomerName: matched ? matched.name : customerLabel.slice(0, 200),
        willCreateCustomer,
        shippingAddress: rawShipping ? rawShipping.slice(0, 500) : null,
        status: opts.defaultInvoiceStatus,
        warnings,
      };

      previewRows.push({
        rowNumber: rec.rowNumber,
        action,
        reason,
        warnings,
        normalized: normalized as unknown as Record<string, unknown>,
      });
    }
  }

  return {
    entityType,
    detectedEntityType,
    delimiter: parsed.delimiter,
    headers: parsed.headers,
    columnMapping,
    repairedMultilineRows: parsed.repairedMultilineRows,
    totalRows: parsed.records.length,
    summary: {
      willCreate,
      willUpdate,
      willRenameSku,
      willSkip,
      errorCount,
      warningCount,
      categoriesToCreate: Array.from(categoriesToCreate),
      customersToCreate: Array.from(customersToCreate),
    },
    rows: previewRows,
  };
}

export async function commitImport(
  businessId: string,
  userId: string,
  req: Request,
  input: ImportRequestInput
) {
  const preview = await analyzeAndPreviewImport(businessId, input);
  const opts: Required<ImportOptions> = { ...DEFAULT_OPTS, ...(input.options ?? {}) };

  const actionableRows = preview.rows.filter(
    (r) => r.action === 'create' || r.action === 'update' || r.action === 'rename_sku'
  );

  if (actionableRows.length === 0) {
    return {
      entityType: preview.entityType,
      created: 0,
      updated: 0,
      skipped: preview.summary.willSkip,
      errors: preview.summary.errorCount,
      categoriesCreated: 0,
      customersCreated: 0,
    };
  }

  if (preview.entityType === 'invoices') {
    const entitlement = evaluateLocalLicenseEntitlement();
    if (entitlement.enforced) {
      if (!entitlement.valid) {
        throw ApiError.forbidden(
          entitlement.reason || 'An active license is required to import invoices.'
        );
      }
      if (entitlement.features.maxInvoices !== -1) {
        const currentCount = await prisma.invoice.count({
          where: { businessId, status: { not: 'CANCELLED' } },
        });
        if (currentCount + actionableRows.length > entitlement.features.maxInvoices) {
          throw ApiError.forbidden(
            `Importing ${actionableRows.length} invoices would exceed your plan limit (${entitlement.features.maxInvoices}).`
          );
        }
      }
    }
  }

  let created = 0;
  let updated = 0;
  let categoriesCreated = 0;
  let customersCreated = 0;

  await prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      if (preview.entityType === 'products') {
        const existingCategories = await tx.category.findMany({
          where: { businessId },
          select: { id: true, name: true, isActive: true },
        });
        const catMap = new Map<string, string>();
        for (const c of existingCategories) {
          catMap.set(c.name.trim().toLowerCase(), c.id);
        }

        if (opts.autoCreateCategories) {
          for (const catName of preview.summary.categoriesToCreate) {
            const key = catName.trim().toLowerCase();
            if (!catMap.has(key)) {
              const createdCat = await tx.category.create({
                data: {
                  businessId,
                  name: catName.trim().slice(0, 100),
                  color: '#6366f1',
                },
              });
              catMap.set(key, createdCat.id);
              categoriesCreated++;
            }
          }
        }

        for (const row of actionableRows) {
          const norm = row.normalized as unknown as NormalizedProductRow;
          const catId = norm.categoryName ? catMap.get(norm.categoryName.trim().toLowerCase()) ?? null : null;

          if (row.action === 'update') {
            const existing = await tx.product.findFirst({
              where: { businessId, sku: norm.sku, deletedAt: null },
            });
            if (existing) {
              await tx.product.update({
                where: { id: existing.id },
                data: {
                  name: norm.name,
                  description: norm.description,
                  categoryId: catId ?? existing.categoryId,
                  sellingPrice: norm.sellingPrice,
                  purchasePrice: norm.purchasePrice,
                  taxRate: norm.taxRate,
                  unit: norm.unit,
                  stockQuantity: norm.stockQuantity,
                },
              });
              updated++;
              continue;
            }
          }

          await tx.product.create({
            data: {
              businessId,
              categoryId: catId,
              name: norm.name,
              sku: norm.sku,
              description: norm.description,
              sellingPrice: norm.sellingPrice,
              purchasePrice: norm.purchasePrice,
              taxRate: norm.taxRate,
              unit: norm.unit,
              stockQuantity: norm.stockQuantity,
              lowStockThreshold: norm.lowStockThreshold,
            },
          });
          created++;
        }
      } else if (preview.entityType === 'customers') {
        const existing = await tx.customer.findMany({
          where: { businessId, deletedAt: null },
          select: { id: true, name: true },
        });
        const custByNameLower = new Map<string, string>();
        for (const c of existing) {
          custByNameLower.set(c.name.replace(/\s+/g, ' ').trim().toLowerCase(), c.id);
        }

        for (const row of actionableRows) {
          const norm = row.normalized as unknown as NormalizedCustomerRow;
          const key = norm.name.toLowerCase();
          const existingId = custByNameLower.get(key);

          if (row.action === 'update' && existingId) {
            await tx.customer.update({
              where: { id: existingId },
              data: {
                phone: norm.phone,
                email: norm.email,
                addressLine1: norm.addressLine1,
                city: norm.city,
                state: norm.state,
                pincode: norm.pincode,
                taxNumber: norm.taxNumber,
                notes: norm.notes,
              },
            });
            updated++;
          } else if (!existingId) {
            const c = await tx.customer.create({
              data: {
                businessId,
                name: norm.name,
                phone: norm.phone,
                email: norm.email,
                addressLine1: norm.addressLine1,
                city: norm.city,
                state: norm.state,
                pincode: norm.pincode,
                taxNumber: norm.taxNumber,
                notes: norm.notes,
              },
            });
            custByNameLower.set(key, c.id);
            created++;
          }
        }
      } else {
        // Invoices
        const dbCustomers = await tx.customer.findMany({
          where: { businessId, deletedAt: null },
          select: { id: true, name: true },
        });
        const knownCustomers = [...dbCustomers];
        let maxNumericInvoiceNo = 0;

        for (const row of actionableRows) {
          const norm = row.normalized as unknown as NormalizedInvoiceRow;
          let resolvedCustomer = matchCustomerNameForInvoice(norm.billingLabel, knownCustomers);

          if (!resolvedCustomer) {
            if (!opts.autoCreateCustomers) {
              continue;
            }
            const safeName = /[a-zA-Z]/.test(norm.matchedCustomerName)
              ? norm.matchedCustomerName
              : `Customer ${norm.matchedCustomerName}`;
            const createdCust = await tx.customer.create({
              data: {
                businessId,
                name: safeName.slice(0, 200),
                addressLine1:
                  norm.billingLabel !== safeName ? norm.billingLabel.slice(0, 300) : null,
              },
            });
            resolvedCustomer = { id: createdCust.id, name: createdCust.name };
            knownCustomers.push(resolvedCustomer);
            customersCreated++;
          }

          const isPaid = norm.status === 'PAID';
          const amountPaid = isPaid ? norm.totalAmount : 0;
          const amountDue = isPaid ? 0 : norm.totalAmount;

          const createdInv = await tx.invoice.create({
            data: {
              businessId,
              customerId: resolvedCustomer.id,
              invoiceNumber: norm.invoiceNumber,
              invoiceDate: new Date(norm.invoiceDate),
              documentType: 'INVOICE',
              status: isPaid ? 'PAID' : 'ISSUED',
              notes:
                norm.billingLabel !== resolvedCustomer.name
                  ? `Imported Billing: ${norm.billingLabel}`
                  : 'Imported from CSV',
              shippingAddress: norm.shippingAddress,
              subtotal: norm.totalAmount,
              discountAmount: 0,
              taxAmount: 0,
              totalAmount: norm.totalAmount,
              amountPaid,
              amountDue,
              items: {
                create: [
                  {
                    productName: 'Imported Invoice Total',
                    productSku: 'IMPORTED',
                    unitPrice: norm.totalAmount,
                    purchaseCostSnapshot: 0,
                    taxRate: 0,
                    unit: 'pcs',
                    quantity: 1,
                    discountValue: 0,
                    discountAmount: 0,
                    taxAmount: 0,
                    lineTotal: norm.totalAmount,
                  },
                ],
              },
            },
          });

          if (isPaid && norm.totalAmount > 0) {
            await tx.payment.create({
              data: {
                invoiceId: createdInv.id,
                businessId,
                amount: norm.totalAmount,
                paymentDate: new Date(norm.invoiceDate),
                paymentMethod: 'OTHER',
                referenceNumber: `IMP-${norm.invoiceNumber}`.slice(0, 100),
                notes: 'Imported settled invoice payment',
              },
            });
          }

          const numericMatch = /(\d+)$/.exec(norm.invoiceNumber.trim());
          if (numericMatch) {
            const parsedNum = parseInt(numericMatch[1], 10);
            if (Number.isFinite(parsedNum) && parsedNum > maxNumericInvoiceNo) {
              maxNumericInvoiceNo = parsedNum;
            }
          }

          created++;
        }

        if (opts.updateInventoryCounter && maxNumericInvoiceNo > 0) {
          const biz = await tx.business.findUnique({
            where: { id: businessId },
            select: { invoiceCounter: true },
          });
          if (biz && maxNumericInvoiceNo > biz.invoiceCounter) {
            await tx.business.update({
              where: { id: businessId },
              data: { invoiceCounter: maxNumericInvoiceNo },
            });
          }
        }
      }
    },
    { timeout: 30000 }
  );

  const auditAction =
    preview.entityType === 'products'
      ? 'PRODUCT_CREATED'
      : preview.entityType === 'customers'
      ? 'CUSTOMER_CREATED'
      : 'INVOICE_CREATED';

  await auditLog({
    userId,
    businessId,
    action: auditAction,
    resourceType: 'DataImport',
    metadata: {
      entityType: preview.entityType,
      created,
      updated,
      skipped: preview.summary.willSkip,
      categoriesCreated,
      customersCreated,
    },
    req,
  });

  return {
    entityType: preview.entityType,
    created,
    updated,
    skipped: preview.summary.willSkip,
    errors: preview.summary.errorCount,
    categoriesCreated,
    customersCreated,
  };
}

export async function exportBusinessData(
  businessId: string,
  options: {
    entityType: ImportEntityType | 'categories' | 'all';
    format?: ExportFormat;
    csvPreset?: CsvPreset;
    delimiter?: CsvDelimiter;
  }
): Promise<{
  filename: string;
  mimeType: string;
  content: string;
  recordCount: number;
}> {
  const format: ExportFormat = options.format ?? 'csv';
  const preset: CsvPreset = options.csvPreset ?? 'bizinvoice_full';
  const delimiter: CsvDelimiter =
    options.delimiter ?? (preset === 'external_compatible' ? ';' : ',');
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (options.entityType === 'all' || format === 'json') {
    const [business, categories, products, customers, invoices] = await Promise.all([
      prisma.business.findUnique({
        where: { id: businessId },
        select: {
          name: true,
          tagline: true,
          taxNumber: true,
          currency: true,
          invoicePrefix: true,
          invoiceCounter: true,
        },
      }),
      options.entityType === 'all' || options.entityType === 'categories'
        ? prisma.category.findMany({ where: { businessId, isActive: true }, orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      options.entityType === 'all' || options.entityType === 'products'
        ? prisma.product.findMany({
            where: { businessId, deletedAt: null, isActive: true },
            orderBy: { name: 'asc' },
            include: { category: { select: { name: true } } },
          })
        : Promise.resolve([]),
      options.entityType === 'all' || options.entityType === 'customers'
        ? prisma.customer.findMany({ where: { businessId, deletedAt: null }, orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      options.entityType === 'all' || options.entityType === 'invoices'
        ? prisma.invoice.findMany({
            where: { businessId },
            orderBy: { invoiceDate: 'desc' },
            include: {
              customer: { select: { name: true, phone: true, taxNumber: true } },
              items: true,
              payments: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const payload =
      options.entityType === 'all'
        ? {
            exportedAt: new Date().toISOString(),
            format: 'BIZINVOICE_DATA_EXPORT_V1',
            business,
            categories,
            products,
            customers,
            invoices,
          }
        : options.entityType === 'categories'
        ? categories
        : options.entityType === 'products'
        ? products
        : options.entityType === 'customers'
        ? customers
        : invoices;

    const recordCount =
      options.entityType === 'all'
        ? categories.length + products.length + customers.length + invoices.length
        : Array.isArray(payload)
        ? payload.length
        : 0;

    return {
      filename: `bizinvoice-${options.entityType}-${dateStamp}.json`,
      mimeType: 'application/json; charset=utf-8',
      content: JSON.stringify(payload, null, 2),
      recordCount,
    };
  }

  if (options.entityType === 'products') {
    const products = await prisma.product.findMany({
      where: { businessId, deletedAt: null, isActive: true },
      orderBy: [{ sku: 'asc' }, { name: 'asc' }],
      include: { category: { select: { name: true } } },
    });

    if (preset === 'external_compatible') {
      const headers = ['Code', 'Name', 'Description', 'Category', 'Units', 'Price', 'Price2', 'TaxRate', 'Stock', 'Cost'];
      const rows = products.map((p) => [
        p.sku,
        p.name,
        p.description ?? '',
        p.category?.name ?? '',
        p.unit,
        Number(p.sellingPrice),
        '',
        Number(p.taxRate),
        p.stockQuantity,
        p.purchasePrice !== null ? Number(p.purchasePrice) : '',
      ]);
      return {
        filename: `products-export-${dateStamp}.csv`,
        mimeType: 'text/csv; charset=utf-8',
        content: formatCsv(headers, rows, { delimiter, includeBom: true, trailingDelimiter: delimiter === ';' }),
        recordCount: products.length,
      };
    }

    const headers = [
      'SKU',
      'Name',
      'Description',
      'Category',
      'Unit',
      'SellingPrice',
      'PurchasePrice',
      'TaxRate',
      'StockQuantity',
      'LowStockThreshold',
    ];
    const rows = products.map((p) => [
      p.sku,
      p.name,
      p.description ?? '',
      p.category?.name ?? '',
      p.unit,
      Number(p.sellingPrice),
      p.purchasePrice !== null ? Number(p.purchasePrice) : '',
      Number(p.taxRate),
      p.stockQuantity,
      p.lowStockThreshold,
    ]);
    return {
      filename: `products-export-${dateStamp}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      content: formatCsv(headers, rows, { delimiter, includeBom: true }),
      recordCount: products.length,
    };
  }

  if (options.entityType === 'customers') {
    const customers = await prisma.customer.findMany({
      where: { businessId, deletedAt: null },
      orderBy: { name: 'asc' },
    });

    if (preset === 'external_compatible') {
      const headers = ['Name', 'Tax Number', 'Address', 'Town', 'State', 'Post Code', 'Country', 'Phone', 'Mobile', 'Email', 'Note'];
      const rows = customers.map((c) => [
        c.name,
        c.taxNumber ?? '',
        c.addressLine1 ?? '',
        c.city ?? '',
        c.state ?? '',
        c.pincode ?? '',
        '',
        c.phone ?? '',
        '',
        c.email ?? '',
        c.notes ?? '',
      ]);
      return {
        filename: `customers-export-${dateStamp}.csv`,
        mimeType: 'text/csv; charset=utf-8',
        content: formatCsv(headers, rows, { delimiter, includeBom: true, trailingDelimiter: delimiter === ';' }),
        recordCount: customers.length,
      };
    }

    const headers = ['Name', 'TaxNumber', 'Address', 'City', 'State', 'Pincode', 'Phone', 'Email', 'Notes'];
    const rows = customers.map((c) => [
      c.name,
      c.taxNumber ?? '',
      c.addressLine1 ?? '',
      c.city ?? '',
      c.state ?? '',
      c.pincode ?? '',
      c.phone ?? '',
      c.email ?? '',
      c.notes ?? '',
    ]);
    return {
      filename: `customers-export-${dateStamp}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      content: formatCsv(headers, rows, { delimiter, includeBom: true }),
      recordCount: customers.length,
    };
  }

  if (options.entityType === 'categories') {
    const categories = await prisma.category.findMany({
      where: { businessId, isActive: true },
      orderBy: { name: 'asc' },
      include: { _count: { select: { products: { where: { deletedAt: null } } } } },
    });
    const headers = ['Name', 'Description', 'Color', 'ProductCount'];
    const rows = categories.map((c) => [c.name, c.description ?? '', c.color ?? '#6366f1', c._count.products]);
    return {
      filename: `categories-export-${dateStamp}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      content: formatCsv(headers, rows, { delimiter, includeBom: true }),
      recordCount: categories.length,
    };
  }

  // Invoices
  const invoices = await prisma.invoice.findMany({
    where: { businessId },
    orderBy: [{ invoiceDate: 'desc' }, { invoiceNumber: 'desc' }],
    include: { customer: { select: { name: true, phone: true, taxNumber: true } } },
  });

  if (preset === 'external_compatible') {
    const headers = ['Invoice Date', 'Invoice Number', 'Invoice Total', 'Billing Address', 'Shipping Address'];
    const rows = invoices.map((inv) => [
      formatUtcDateDisplay(inv.invoiceDate),
      inv.invoiceNumber,
      Number(inv.totalAmount).toFixed(2),
      inv.customer?.name ?? '',
      inv.shippingAddress ?? '',
    ]);
    return {
      filename: `invoices-export-${dateStamp}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      content: formatCsv(headers, rows, { delimiter, includeBom: true, trailingDelimiter: delimiter === ';' }),
      recordCount: invoices.length,
    };
  }

  const headers = [
    'InvoiceNumber',
    'InvoiceDate',
    'DueDate',
    'DocumentType',
    'Status',
    'CustomerName',
    'CustomerPhone',
    'CustomerTaxNumber',
    'Subtotal',
    'DiscountAmount',
    'TaxAmount',
    'ShippingCharge',
    'TotalAmount',
    'AmountPaid',
    'AmountDue',
    'Notes',
  ];
  const rows = invoices.map((inv) => [
    inv.invoiceNumber,
    formatUtcDateDisplay(inv.invoiceDate),
    inv.dueDate ? formatUtcDateDisplay(inv.dueDate) : '',
    inv.documentType,
    inv.status,
    inv.customer?.name ?? '',
    inv.customer?.phone ?? '',
    inv.customer?.taxNumber ?? '',
    Number(inv.subtotal).toFixed(2),
    Number(inv.discountAmount).toFixed(2),
    Number(inv.taxAmount).toFixed(2),
    Number(inv.shippingCharge).toFixed(2),
    Number(inv.totalAmount).toFixed(2),
    Number(inv.amountPaid).toFixed(2),
    Number(inv.amountDue).toFixed(2),
    inv.notes ?? '',
  ]);
  return {
    filename: `invoices-export-${dateStamp}.csv`,
    mimeType: 'text/csv; charset=utf-8',
    content: formatCsv(headers, rows, { delimiter, includeBom: true }),
    recordCount: invoices.length,
  };
}


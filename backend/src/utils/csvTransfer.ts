/**
 * Flexible CSV & Data Transfer Utilities
 *
 * Designed specifically for clean interoperability with third-party desktop
 * billing/invoicing software exports (UTF-8 BOM, `;` or `,` or `\t` delimiters,
 * trailing delimiter columns, Indian number formatting like `1,22,050.00`,
 * `DD-MM-YYYY` dates, and broken unquoted multiline fields) as well as clean
 * Excel-ready exports.
 */

export type CsvDelimiter = ';' | ',' | '\t';
export type ImportEntityType = 'products' | 'customers' | 'invoices';

export interface ParsedCsvResult {
  delimiter: CsvDelimiter;
  headers: string[];
  rawRows: string[][];
  records: Array<{ rowNumber: number; values: Record<string, string> }>;
  repairedMultilineRows: number;
}

const HEADER_ALIASES: Record<string, string[]> = {
  // Products
  code: ['code', 'sku', 'item code', 'product code', 'item_code', 'product_code', 'barcode'],
  name: ['name', 'product name', 'item name', 'customer name', 'title', 'item'],
  description: ['description', 'desc', 'details', 'item description'],
  category: ['category', 'group', 'category name', 'item category', 'dept', 'department'],
  units: ['units', 'unit', 'uom', 'measure'],
  price: ['price', 'selling price', 'selling_price', 'rate', 'unit price', 'sale price', 'sales price'],
  price2: ['price2', 'price 2', 'alt price', 'wholesale price', 'mrp'],
  taxRate: ['taxrate', 'tax rate', 'tax_rate', 'gst', 'gst %', 'tax %', 'tax'],
  stock: ['stock', 'stockquantity', 'stock quantity', 'stock_quantity', 'qty', 'quantity', 'opening stock'],
  cost: ['cost', 'purchase price', 'purchase_price', 'buy price', 'cost price'],
  lowStockThreshold: ['lowstockthreshold', 'low stock threshold', 'min stock', 'reorder level'],

  // Customers
  taxNumber: ['tax number', 'taxnumber', 'tax_number', 'gstin', 'vat', 'trn', 'gst no', 'tax id'],
  address: ['address', 'addressline1', 'address line 1', 'billing address', 'street'],
  town: ['town', 'city', 'district'],
  state: ['state', 'province', 'region'],
  postCode: ['post code', 'postcode', 'pincode', 'pin code', 'zip', 'zip code', 'postal code'],
  country: ['country', 'nation'],
  phone: ['phone', 'telephone', 'tel', 'phone number'],
  mobile: ['mobile', 'cell', 'whatsapp', 'mobile number'],
  email: ['email', 'e-mail', 'email address'],
  note: ['note', 'notes', 'remarks', 'comment'],

  // Invoices
  invoiceDate: ['invoice date', 'invoicedate', 'invoice_date', 'date', 'bill date'],
  invoiceNumber: ['invoice number', 'invoicenumber', 'invoice_number', 'inv no', 'bill no', 'invoice #'],
  invoiceTotal: ['invoice total', 'invoicetotal', 'invoice_total', 'total', 'total amount', 'amount', 'grand total'],
  billingAddress: ['billing address', 'billingaddress', 'billing_address', 'customer', 'customer name', 'party', 'party name'],
  shippingAddress: ['shipping address', 'shippingaddress', 'shipping_address', 'ship to'],
  invoiceStatus: ['status', 'invoice status', 'payment status'],
  amountPaid: ['amount paid', 'paid', 'received'],
};

export function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

export function detectDelimiter(sampleText: string): CsvDelimiter {
  const cleaned = sampleText.replace(/^\uFEFF/, '');
  const firstLineEnd = cleaned.search(/\r?\n/);
  const firstLine = firstLineEnd === -1 ? cleaned : cleaned.slice(0, firstLineEnd);

  let semicolons = 0;
  let commas = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ';') semicolons++;
      else if (ch === ',') commas++;
      else if (ch === '\t') tabs++;
    }
  }

  if (tabs > semicolons && tabs > commas) return '\t';
  if (semicolons >= commas && semicolons > 0) return ';';
  return ',';
}

/**
 * Splits CSV text into logical records while respecting RFC-4180 quotes.
 */
function parseRawDelimitedRecords(text: string, delimiter: CsvDelimiter): Array<{ lineStart: number; fields: string[] }> {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: Array<{ lineStart: number; fields: string[] }> = [];

  let fields: string[] = [];
  let current = '';
  let inQuotes = false;
  let lineNumber = 1;
  let rowLineStart = 1;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        if (ch === '\n') lineNumber++;
        current += ch;
      }
      continue;
    }

    if (ch === '"' && current.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current);
      current = '';
    } else if (ch === '\r' && next === '\n') {
      fields.push(current);
      rows.push({ lineStart: rowLineStart, fields });
      fields = [];
      current = '';
      i++;
      lineNumber++;
      rowLineStart = lineNumber;
    } else if (ch === '\n' || ch === '\r') {
      fields.push(current);
      rows.push({ lineStart: rowLineStart, fields });
      fields = [];
      current = '';
      lineNumber++;
      rowLineStart = lineNumber;
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || fields.length > 0) {
    fields.push(current);
    rows.push({ lineStart: rowLineStart, fields });
  }

  return rows;
}

/**
 * Parses third-party CSV text cleanly, repairing broken unquoted multiline fields
 * (where an external exporter emitted a raw newline inside an unquoted address/note
 * so a single logical row was split across multiple physical lines).
 */
export function parseFlexibleCsv(
  rawText: string,
  preferredDelimiter?: CsvDelimiter
): ParsedCsvResult {
  const delimiter = preferredDelimiter ?? detectDelimiter(rawText);
  const rawParsed = parseRawDelimitedRecords(rawText, delimiter);

  // Drop completely empty trailing lines before inspecting header
  const nonBlankRows = rawParsed.filter((r) => !(r.fields.length === 1 && r.fields[0].trim() === ''));
  if (nonBlankRows.length === 0) {
    return {
      delimiter,
      headers: [],
      rawRows: [],
      records: [],
      repairedMultilineRows: 0,
    };
  }

  const headerFields = [...nonBlankRows[0].fields];
  const hadTrailingEmptyCol = headerFields.length > 1 && headerFields[headerFields.length - 1].trim() === '';

  // Trim trailing empty header cell generated by trailing semicolons like `Code;Name;...;`
  const cleanHeaders = (hadTrailingEmptyCol ? headerFields.slice(0, -1) : headerFields).map((h) => h.trim());
  const targetColCount = cleanHeaders.length;

  // Stitch broken unquoted multiline records so field count reaches targetColCount
  const stitched: Array<{ lineStart: number; fields: string[] }> = [];
  let repairedMultilineRows = 0;
  let i = 1;

  while (i < nonBlankRows.length) {
    const base = {
      lineStart: nonBlankRows[i].lineStart,
      fields: [...nonBlankRows[i].fields],
    };

    if (base.fields.length < targetColCount && i + 1 < nonBlankRows.length) {
      let didStitch = false;
      while (base.fields.length < targetColCount && i + 1 < nonBlankRows.length) {
        i++;
        const cont = nonBlankRows[i].fields;
        const lastIdx = base.fields.length - 1;
        const glue = base.fields[lastIdx].trim().length > 0 && cont[0].trim().length > 0 ? '\n' : '';
        base.fields[lastIdx] = `${base.fields[lastIdx].trimEnd()}${glue}${cont[0]}`;
        for (let k = 1; k < cont.length; k++) {
          base.fields.push(cont[k]);
        }
        didStitch = true;
      }
      if (didStitch) {
        repairedMultilineRows++;
      }
    }

    stitched.push(base);
    i++;
  }

  const normalizedRows: string[][] = [];
  const records: Array<{ rowNumber: number; values: Record<string, string> }> = [];

  for (const row of stitched) {
    const trimmedCols = row.fields.slice(0, cleanHeaders.length);

    while (trimmedCols.length < cleanHeaders.length) {
      trimmedCols.push('');
    }

    if (trimmedCols.every((c) => c.trim() === '')) continue;

    const recordValues: Record<string, string> = {};
    for (let c = 0; c < cleanHeaders.length; c++) {
      const header = cleanHeaders[c] || `Column_${c + 1}`;
      recordValues[header] = trimmedCols[c].trim();
    }

    normalizedRows.push(trimmedCols.map((c) => c.trim()));
    records.push({
      rowNumber: row.lineStart,
      values: recordValues,
    });
  }

  return {
    delimiter,
    headers: cleanHeaders,
    rawRows: normalizedRows,
    records,
    repairedMultilineRows,
  };
}

export function detectEntityTypeFromHeaders(headers: string[]): ImportEntityType {
  const norm = headers.map(normalizeHeaderKey);
  const has = (keys: string[]) => keys.some((k) => norm.includes(k));

  if (has(['invoice number', 'invoicenumber', 'invoice_number', 'invoice total', 'invoicetotal', 'invoice date'])) {
    return 'invoices';
  }
  if (has(['code', 'sku', 'price', 'selling price', 'stock', 'cost', 'taxrate', 'units'])) {
    return 'products';
  }
  if (has(['tax number', 'town', 'post code', 'mobile', 'phone', 'email', 'note'])) {
    return 'customers';
  }
  return 'products';
}

export function buildAutoColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeaderKey(h) }));

  for (const [canonicalField, aliases] of Object.entries(HEADER_ALIASES)) {
    const exactMatch = normalizedHeaders.find((h) => aliases.includes(h.norm));
    if (exactMatch) {
      mapping[canonicalField] = exactMatch.raw;
    }
  }
  return mapping;
}

/**
 * Parses localized / Indian comma-formatted numbers like `1,22,050.00`, `₹4,500`, `46.35`.
 */
export function parseFlexibleMoney(raw: string | number | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Strip currency signs, spaces, and thousands grouping commas
  const sanitized = trimmed.replace(/[₹$€£,\s]/g, '');
  if (!sanitized || sanitized === '-') return null;
  const num = Number(sanitized);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Parses `DD-MM-YYYY`, `DD/MM/YYYY`, `YYYY-MM-DD`, or ISO strings into a UTC noon Date.
 */
export function parseFlexibleDate(raw: string | undefined | null): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      return d;
    }
    return null;
  }

  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      return d;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats a table into Excel-friendly UTF-8 BOM CSV with safe escaping.
 */
export function formatCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  options: { delimiter?: CsvDelimiter; includeBom?: boolean; trailingDelimiter?: boolean } = {}
): string {
  const delimiter = options.delimiter ?? ',';
  const includeBom = options.includeBom !== false;
  const trailingDelimiter = options.trailingDelimiter ?? false;

  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    if (val === undefined || val === null) return '';
    const str = String(val);
    if (
      str.includes(delimiter) ||
      str.includes('"') ||
      str.includes('\n') ||
      str.includes('\r')
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines: string[] = [];
  const suffix = trailingDelimiter ? delimiter : '';
  lines.push(headers.map(escapeCell).join(delimiter) + suffix);
  for (const row of rows) {
    lines.push(row.map(escapeCell).join(delimiter) + suffix);
  }

  const body = lines.join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}

export function sanitizeSku(rawCode: string, fallbackPrefix = 'IMP', index = 1): string {
  const cleaned = rawCode
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9\-_]/g, '');
  if (cleaned.length >= 2) {
    return cleaned.slice(0, 90);
  }
  if (cleaned.length === 1) {
    return `${fallbackPrefix}-${cleaned}`.slice(0, 90);
  }
  return `${fallbackPrefix}-${String(index).padStart(4, '0')}`;
}

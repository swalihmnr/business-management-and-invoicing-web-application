import { apiClient } from './axios';

export type ImportEntityType = 'products' | 'customers' | 'invoices';
export type ExportEntityType = ImportEntityType | 'categories' | 'all';
export type CsvDelimiter = 'auto' | ';' | ',' | '\t';

export interface ImportOptionsPayload {
  duplicateProductStrategy?: 'smart' | 'auto_suffix' | 'update' | 'skip';
  duplicateCustomerStrategy?: 'skip' | 'update';
  duplicateInvoiceStrategy?: 'skip' | 'auto_suffix';
  defaultInvoiceStatus?: 'PAID' | 'ISSUED';
  autoCreateCategories?: boolean;
  autoCreateCustomers?: boolean;
  updateInventoryCounter?: boolean;
}

export interface PreviewRowItem {
  rowNumber: number;
  action: 'create' | 'update' | 'rename_sku' | 'skip' | 'error';
  reason?: string;
  warnings: string[];
  normalized: Record<string, unknown>;
}

export interface ImportPreviewResponse {
  entityType: ImportEntityType;
  detectedEntityType: ImportEntityType;
  delimiter: ';' | ',' | '\t';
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

export interface ImportCommitResponse {
  entityType: ImportEntityType;
  created: number;
  updated: number;
  skipped: number;
  errors: number;
  categoriesCreated: number;
  customersCreated: number;
}

export async function previewDataImport(payload: {
  entityType: ImportEntityType | 'auto';
  csvText: string;
  delimiter?: CsvDelimiter;
  columnMapping?: Record<string, string>;
  options?: ImportOptionsPayload;
}): Promise<ImportPreviewResponse> {
  const res = await apiClient.post('/data-transfer/import/preview', payload, { timeout: 120000 });
  return res.data.data;
}

export async function commitDataImport(payload: {
  entityType: ImportEntityType | 'auto';
  csvText: string;
  delimiter?: CsvDelimiter;
  columnMapping?: Record<string, string>;
  options?: ImportOptionsPayload;
}): Promise<ImportCommitResponse> {
  const res = await apiClient.post('/data-transfer/import/commit', payload, { timeout: 120000 });
  return res.data.data;
}

export async function downloadExportFile(params: {
  entityType: ExportEntityType;
  format: 'csv' | 'json';
  csvPreset?: 'bizinvoice_full' | 'external_compatible';
  delimiter?: ';' | ',' | '\t';
}): Promise<{ filename: string; recordCount: number }> {
  const res = await apiClient.get('/data-transfer/export', {
    params,
    responseType: 'blob',
    timeout: 120000,
  });

  const disposition = res.headers['content-disposition'] as string | undefined;
  const headerName = res.headers['x-export-filename'] as string | undefined;
  let filename = headerName || `bizinvoice-${params.entityType}.${params.format}`;
  if (!headerName && disposition) {
    const match = /filename="([^"]+)"/.exec(disposition);
    if (match?.[1]) filename = match[1];
  }

  const recordCount = Number(res.headers['x-export-count'] || 0);
  const blob = new Blob([res.data], {
    type: String(res.headers['content-type'] || 'application/octet-stream'),
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { filename, recordCount };
}

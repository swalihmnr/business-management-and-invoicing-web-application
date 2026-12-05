import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Upload,
  Download,
  FileSpreadsheet,
  FileJson,
  CheckCircle2,
  RefreshCw,
  ArrowRightLeft,
  SlidersHorizontal,
  Database,
  Layers,
  Users,
  Package,
  FileText,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import {
  previewDataImport,
  commitDataImport,
  downloadExportFile,
  type ImportEntityType,
  type ExportEntityType,
  type CsvDelimiter,
  type ImportOptionsPayload,
  type ImportPreviewResponse,
  type PreviewRowItem,
} from '../../api/dataTransfer.api';
import { useProductStore } from '../../store/product.store';
import { useCustomerStore } from '../../store/customer.store';
import { useCategoryStore } from '../../store/category.store';
import { useInvoiceStore } from '../../store/invoice.store';

type PageTab = 'import' | 'export';
type PreviewFilter = 'all' | 'actionable' | 'warnings' | 'skipped' | 'errors';

const CANONICAL_FIELDS: Record<ImportEntityType, Array<{ key: string; label: string; required?: boolean }>> = {
  products: [
    { key: 'code', label: 'SKU / Code' },
    { key: 'name', label: 'Product Name', required: true },
    { key: 'category', label: 'Category' },
    { key: 'units', label: 'Unit (pcs, kg...)' },
    { key: 'price', label: 'Selling Price' },
    { key: 'price2', label: 'Alt / Secondary Price' },
    { key: 'taxRate', label: 'Tax Rate (%)' },
    { key: 'stock', label: 'Stock Quantity' },
    { key: 'cost', label: 'Purchase Cost' },
    { key: 'description', label: 'Description' },
  ],
  customers: [
    { key: 'name', label: 'Customer Name', required: true },
    { key: 'taxNumber', label: 'Tax / GSTIN' },
    { key: 'address', label: 'Billing Address' },
    { key: 'town', label: 'Town / City' },
    { key: 'state', label: 'State' },
    { key: 'postCode', label: 'Post Code / PIN' },
    { key: 'country', label: 'Country' },
    { key: 'phone', label: 'Phone' },
    { key: 'mobile', label: 'Mobile' },
    { key: 'email', label: 'Email' },
    { key: 'note', label: 'Notes' },
  ],
  invoices: [
    { key: 'invoiceDate', label: 'Invoice Date', required: true },
    { key: 'invoiceNumber', label: 'Invoice Number', required: true },
    { key: 'invoiceTotal', label: 'Invoice Total', required: true },
    { key: 'billingAddress', label: 'Customer / Billing Address' },
    { key: 'shippingAddress', label: 'Shipping Address' },
  ],
};

const SAMPLE_CSVS: Record<ImportEntityType, string> = {
  products:
    '\uFEFFCode;Name;Description;Category;Units;Price;Price2;TaxRate;Stock;Cost;\n' +
    '001;LC 168;;Wood;pcs;170;;0;68;83;\n' +
    '002;PMG 2481;;Glass;pcs;110;;0;11;46.35;\n' +
    '021;POSTER DESIGN;;Service;pcs;;;0;;;\n',
  customers:
    '\uFEFFName;Tax Number;Address;Town;State;Post Code;Country;Phone;Mobile;Email;Note;\n' +
    'ACME TRADERS;32ABCDE1234F1Z5;MG Road;Kochi;Kerala;682016;India;;9876543210;accounts@acme.in;VIP client;\n',
  invoices:
    '\uFEFFInvoice Date;Invoice Number;Invoice Total;Billing Address;Shipping Address;\n' +
    '26-08-2025;00001;1,440.00;ACME TRADERS;;\n' +
    '27-08-2025;00002;1,22,050.00;RETRACE KERALA INDIA;;\n',
};

export const DataTransferPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'export' ? 'export' : 'import';
  const initialEntityParam = searchParams.get('entity');
  const initialEntity: ImportEntityType | 'auto' =
    initialEntityParam === 'products' || initialEntityParam === 'customers' || initialEntityParam === 'invoices'
      ? initialEntityParam
      : 'auto';

  const [activeTab, setActiveTab] = useState<PageTab>(initialTab);
  const [entityType, setEntityType] = useState<ImportEntityType | 'auto'>(initialEntity);
  const [delimiter, setDelimiter] = useState<CsvDelimiter>('auto');
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState<string>('');
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [showMappingEditor, setShowMappingEditor] = useState(false);

  const [options, setOptions] = useState<ImportOptionsPayload>({
    duplicateProductStrategy: 'smart',
    duplicateCustomerStrategy: 'skip',
    duplicateInvoiceStrategy: 'skip',
    defaultInvoiceStatus: 'PAID',
    autoCreateCategories: true,
    autoCreateCustomers: true,
    updateInventoryCounter: true,
  });

  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);

  // Export state
  const [csvPreset, setCsvPreset] = useState<'bizinvoice_full' | 'external_compatible'>('bizinvoice_full');
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchProducts = useProductStore((s) => s.fetchProducts);
  const fetchCustomers = useCustomerStore((s) => s.fetchCustomers);
  const fetchCategories = useCategoryStore((s) => s.fetchCategories);
  const fetchInvoices = useInvoiceStore((s) => s.fetchInvoices);
  const fetchAllPayments = useInvoiceStore((s) => s.fetchAllPayments);

  const productCount = useProductStore((s) => s.products.length);
  const customerCount = useCustomerStore((s) => s.customers.length);
  const categoryCount = useCategoryStore((s) => s.categories.length);
  const invoiceCount = useInvoiceStore((s) => s.invoices.length);

  useEffect(() => {
    const t = searchParams.get('tab');
    const e = searchParams.get('entity');
    if (t === 'export' || t === 'import') setActiveTab(t);
    if (e === 'products' || e === 'customers' || e === 'invoices') setEntityType(e);
  }, [searchParams]);

  const runPreview = async (
    textToAnalyze = csvText,
    nextEntity = entityType,
    nextDelimiter = delimiter,
    nextMapping = columnMapping,
    nextOptions = options
  ) => {
    if (!textToAnalyze.trim()) {
      setPreview(null);
      return;
    }
    setLoadingPreview(true);
    setLastResult(null);
    try {
      const res = await previewDataImport({
        entityType: nextEntity,
        csvText: textToAnalyze,
        delimiter: nextDelimiter,
        columnMapping: Object.keys(nextMapping).length > 0 ? nextMapping : undefined,
        options: nextOptions,
      });
      setPreview(res);
      setColumnMapping(res.columnMapping);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to parse CSV data');
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setFileName(file.name);
      const text = await file.text();
      setCsvText(text);
      setColumnMapping({});
      await runPreview(text, entityType, delimiter, {}, options);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to read the selected CSV file');
    } finally {
      e.target.value = '';
    }
  };

  const handleCommitImport = async () => {
    if (!preview || !csvText.trim()) return;
    setCommitting(true);
    try {
      const res = await commitDataImport({
        entityType: preview.entityType,
        csvText,
        delimiter: preview.delimiter,
        columnMapping,
        options,
      });

      await Promise.all([
        fetchCategories(),
        fetchProducts(),
        fetchCustomers(),
        fetchInvoices(),
        fetchAllPayments(),
      ]);

      const parts = [
        `${res.created} created`,
        res.updated > 0 ? `${res.updated} updated` : null,
        res.skipped > 0 ? `${res.skipped} skipped` : null,
        res.categoriesCreated > 0 ? `${res.categoriesCreated} new categories` : null,
        res.customersCreated > 0 ? `${res.customersCreated} new customers` : null,
      ]
        .filter(Boolean)
        .join(' • ');

      setLastResult(`Successfully imported ${res.entityType}: ${parts}`);
      toast.success(`Import completed (${res.entityType})`, { description: parts });
      await runPreview(csvText, preview.entityType, preview.delimiter, columnMapping, options);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Import failed');
    } finally {
      setCommitting(false);
    }
  };

  const handleExport = async (entity: ExportEntityType, format: 'csv' | 'json') => {
    const key = `${entity}:${format}`;
    setExportingKey(key);
    try {
      const res = await downloadExportFile({
        entityType: entity,
        format,
        csvPreset,
        delimiter: csvPreset === 'external_compatible' ? ';' : ',',
      });
      toast.success(`Downloaded ${res.filename}`, {
        description: `${res.recordCount} record(s) exported`,
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Export failed');
    } finally {
      setExportingKey(null);
    }
  };

  const filteredPreviewRows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((row) => {
      if (previewFilter === 'actionable') {
        return row.action === 'create' || row.action === 'update' || row.action === 'rename_sku';
      }
      if (previewFilter === 'warnings') return row.warnings.length > 0;
      if (previewFilter === 'skipped') return row.action === 'skip';
      if (previewFilter === 'errors') return row.action === 'error';
      return true;
    });
  }, [preview, previewFilter]);

  const actionableCount = preview
    ? preview.summary.willCreate + preview.summary.willUpdate + preview.summary.willRenameSku
    : 0;

  const inputStyle: React.CSSProperties = {
    padding: '0.45rem 0.65rem',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-medium)',
    background: 'var(--bg-app)',
    color: 'var(--text-primary)',
    fontSize: '0.82rem',
    outline: 'none',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '1400px', margin: '0 auto', width: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <ArrowRightLeft size={24} color="var(--primary-500)" />
            Import &amp; Export Data Center
          </h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Migrate Products, Customers &amp; Invoices from third-party CSVs (`;` or `,`) or export clean Excel CSV / JSON backups
          </p>
        </div>

        {/* Mode Tabs */}
        <div
          style={{
            display: 'inline-flex',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '0.25rem',
            gap: '0.25rem',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.45rem 0.95rem',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.82rem',
              background: activeTab === 'import' ? 'var(--primary-600)' : 'transparent',
              color: activeTab === 'import' ? '#fff' : 'var(--text-secondary)',
            }}
          >
            <Upload size={15} />
            Import Data (CSV)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.45rem 0.95rem',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.82rem',
              background: activeTab === 'export' ? 'var(--primary-600)' : 'transparent',
              color: activeTab === 'export' ? '#fff' : 'var(--text-secondary)',
            }}
          >
            <Download size={15} />
            Export Data (CSV / JSON)
          </button>
        </div>
      </div>

      {activeTab === 'import' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Step 1: Source File / Paste & Controls */}
          <Card style={{ padding: '1.15rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.65rem' }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  style={{ display: 'none' }}
                  onChange={handleFileSelected}
                />
                <Button
                  variant="primary"
                  icon={<Upload size={15} />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose CSV / TXT File
                </Button>

                {fileName && (
                  <Badge variant="info">{fileName}</Badge>
                )}

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Data Type:
                  <select
                    value={entityType}
                    onChange={(e) => {
                      const next = e.target.value as ImportEntityType | 'auto';
                      setEntityType(next);
                      setColumnMapping({});
                      if (csvText.trim()) runPreview(csvText, next, delimiter, {}, options);
                    }}
                    style={inputStyle}
                  >
                    <option value="auto">Auto-Detect from Headers</option>
                    <option value="products">Products &amp; Services</option>
                    <option value="customers">Customers</option>
                    <option value="invoices">Invoices</option>
                  </select>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Delimiter:
                  <select
                    value={delimiter}
                    onChange={(e) => {
                      const next = e.target.value as CsvDelimiter;
                      setDelimiter(next);
                      setColumnMapping({});
                      if (csvText.trim()) runPreview(csvText, entityType, next, {}, options);
                    }}
                    style={inputStyle}
                  >
                    <option value="auto">Auto-Detect (; or ,)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value=",">Comma (,)</option>
                    <option value={'\t'}>Tab</option>
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Load Example:</span>
                {(['products', 'customers', 'invoices'] as ImportEntityType[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      setFileName(`sample-${kind}.csv`);
                      setCsvText(SAMPLE_CSVS[kind]);
                      setEntityType(kind);
                      setColumnMapping({});
                      runPreview(SAMPLE_CSVS[kind], kind, ';', {}, options);
                    }}
                    style={{
                      padding: '0.28rem 0.6rem',
                      fontSize: '0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-medium)',
                      background: 'var(--bg-app)',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      textTransform: 'capitalize',
                    }}
                  >
                    {kind}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Or paste raw CSV content here (UTF-8 BOM, semicolon ';', comma ',', Indian comma totals like 1,22,050.00, DD-MM-YYYY dates, and multiline addresses are automatically repaired)..."
              rows={6}
              style={{
                ...inputStyle,
                width: '100%',
                boxSizing: 'border-box',
                fontFamily: 'monospace',
                fontSize: '0.76rem',
                resize: 'vertical',
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              {/* Import Strategy Options */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center', fontSize: '0.8rem' }}>
                {(preview?.entityType ?? entityType) === 'products' || (entityType === 'auto' && !preview) ? (
                  <>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      Duplicate SKU Rule:
                      <select
                        value={options.duplicateProductStrategy}
                        onChange={(e) => {
                          const nextOpts = {
                            ...options,
                            duplicateProductStrategy: e.target.value as ImportOptionsPayload['duplicateProductStrategy'],
                          };
                          setOptions(nextOpts);
                          if (csvText.trim()) runPreview(csvText, entityType, delimiter, columnMapping, nextOpts);
                        }}
                        style={inputStyle}
                      >
                        <option value="smart">Smart (Update if Same Name / Suffix `-2` if Different)</option>
                        <option value="auto_suffix">Always Keep All (Auto-suffix `-2`)</option>
                        <option value="update">Update Existing Product by SKU</option>
                        <option value="skip">Skip Existing SKUs</option>
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={options.autoCreateCategories !== false}
                        onChange={(e) => {
                          const nextOpts = { ...options, autoCreateCategories: e.target.checked };
                          setOptions(nextOpts);
                          if (csvText.trim()) runPreview(csvText, entityType, delimiter, columnMapping, nextOpts);
                        }}
                      />
                      Auto-create Categories
                    </label>
                  </>
                ) : null}

                {(preview?.entityType ?? entityType) === 'customers' ? (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    Duplicate Customer:
                    <select
                      value={options.duplicateCustomerStrategy}
                      onChange={(e) => {
                        const nextOpts = {
                          ...options,
                          duplicateCustomerStrategy: e.target.value as ImportOptionsPayload['duplicateCustomerStrategy'],
                        };
                        setOptions(nextOpts);
                        if (csvText.trim()) runPreview(csvText, entityType, delimiter, columnMapping, nextOpts);
                      }}
                      style={inputStyle}
                    >
                      <option value="skip">Skip Existing Customer</option>
                      <option value="update">Update Contact Details</option>
                    </select>
                  </label>
                ) : null}

                {(preview?.entityType ?? entityType) === 'invoices' ? (
                  <>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      Imported Status:
                      <select
                        value={options.defaultInvoiceStatus}
                        onChange={(e) => {
                          const nextOpts = {
                            ...options,
                            defaultInvoiceStatus: e.target.value as 'PAID' | 'ISSUED',
                          };
                          setOptions(nextOpts);
                          if (csvText.trim()) runPreview(csvText, entityType, delimiter, columnMapping, nextOpts);
                        }}
                        style={inputStyle}
                      >
                        <option value="PAID">Paid (Historical Settled)</option>
                        <option value="ISSUED">Issued (Open Receivable)</option>
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      Duplicate Invoice #:
                      <select
                        value={options.duplicateInvoiceStrategy}
                        onChange={(e) => {
                          const nextOpts = {
                            ...options,
                            duplicateInvoiceStrategy: e.target.value as 'skip' | 'auto_suffix',
                          };
                          setOptions(nextOpts);
                          if (csvText.trim()) runPreview(csvText, entityType, delimiter, columnMapping, nextOpts);
                        }}
                        style={inputStyle}
                      >
                        <option value="skip">Skip Existing Invoice #</option>
                        <option value="auto_suffix">Keep with Suffix (-2)</option>
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={options.autoCreateCustomers !== false}
                        onChange={(e) => {
                          const nextOpts = { ...options, autoCreateCustomers: e.target.checked };
                          setOptions(nextOpts);
                          if (csvText.trim()) runPreview(csvText, entityType, delimiter, columnMapping, nextOpts);
                        }}
                      />
                      Auto-create Unmatched Customers
                    </label>
                  </>
                ) : null}
              </div>

              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                {preview && (
                  <Button
                    variant="secondary"
                    icon={<SlidersHorizontal size={14} />}
                    onClick={() => setShowMappingEditor((v) => !v)}
                  >
                    {showMappingEditor ? 'Hide Column Map' : 'Column Mapping'}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  icon={<RefreshCw size={14} />}
                  disabled={!csvText.trim() || loadingPreview}
                  onClick={() => runPreview()}
                >
                  {loadingPreview ? 'Analyzing...' : 'Preview & Validate'}
                </Button>
              </div>
            </div>
          </Card>

          {/* Last Import Success Banner */}
          {lastResult && (
            <div
              style={{
                padding: '0.85rem 1.1rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(22, 163, 74, 0.1)',
                border: '1px solid rgba(22, 163, 74, 0.35)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.65rem',
                fontSize: '0.86rem',
                fontWeight: 600,
                color: '#16a34a',
              }}
            >
              <CheckCircle2 size={18} />
              <span>{lastResult}</span>
            </div>
          )}

          {/* Column Mapping Editor */}
          {preview && showMappingEditor && (
            <Card style={{ padding: '1rem 1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <div>
                  <strong style={{ fontSize: '0.9rem' }}>Field Column Mapping</strong>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    Adjust how columns in your CSV map to BizInvoice fields ({preview.entityType})
                  </div>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => runPreview(csvText, preview.entityType, preview.delimiter, columnMapping, options)}
                >
                  Apply Mapping
                </Button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.65rem' }}>
                {CANONICAL_FIELDS[preview.entityType].map((field) => (
                  <label key={field.key} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.76rem' }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {field.label} {field.required ? '*' : ''}
                    </span>
                    <select
                      value={columnMapping[field.key] ?? ''}
                      onChange={(e) => {
                        const updated = { ...columnMapping, [field.key]: e.target.value };
                        setColumnMapping(updated);
                      }}
                      style={inputStyle}
                    >
                      <option value="">-- Not Mapped --</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </Card>
          )}

          {/* Preview Results */}
          {preview && (
            <Card style={{ padding: '1.15rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                  <Badge variant="info">
                    Type: {preview.entityType.toUpperCase()}
                  </Badge>
                  <Badge variant="info">
                    Delimiter: {preview.delimiter === ';' ? 'Semicolon (;)' : preview.delimiter === ',' ? 'Comma (,)' : 'Tab'}
                  </Badge>
                  {preview.repairedMultilineRows > 0 && (
                    <Badge variant="success">
                      <Sparkles size={12} style={{ marginRight: '4px' }} />
                      Repaired {preview.repairedMultilineRows} broken multiline row(s)
                    </Badge>
                  )}
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    {preview.totalRows} row(s) parsed
                  </span>
                </div>

                <Button
                  variant="primary"
                  icon={<Database size={15} />}
                  disabled={actionableCount === 0 || committing}
                  onClick={handleCommitImport}
                >
                  {committing
                    ? 'Importing...'
                    : `Import ${actionableCount} ${preview.entityType} into Database`}
                </Button>
              </div>

              {/* KPI Pills */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '0.6rem' }}>
                <div style={{ padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-md)', background: 'rgba(22, 163, 74, 0.08)', border: '1px solid rgba(22, 163, 74, 0.25)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>NEW CREATE</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#16a34a' }}>{preview.summary.willCreate}</div>
                </div>
                <div style={{ padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-md)', background: 'rgba(37, 99, 235, 0.08)', border: '1px solid rgba(37, 99, 235, 0.25)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>UPDATE EXISTING</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#2563eb' }}>{preview.summary.willUpdate}</div>
                </div>
                <div style={{ padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-md)', background: 'rgba(217, 119, 6, 0.08)', border: '1px solid rgba(217, 119, 6, 0.25)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>AUTO-SUFFIX SKU</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#d97706' }}>{preview.summary.willRenameSku}</div>
                </div>
                <div style={{ padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-md)', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>SKIPPED</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-secondary)' }}>{preview.summary.willSkip}</div>
                </div>
                <div style={{ padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-md)', background: preview.summary.errorCount > 0 ? 'rgba(220, 38, 38, 0.08)' : 'var(--bg-app)', border: `1px solid ${preview.summary.errorCount > 0 ? 'rgba(220, 38, 38, 0.3)' : 'var(--border-subtle)'}` }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>ERRORS</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: preview.summary.errorCount > 0 ? '#dc2626' : 'var(--text-secondary)' }}>
                    {preview.summary.errorCount}
                  </div>
                </div>
              </div>

              {(preview.summary.categoriesToCreate.length > 0 || preview.summary.customersToCreate.length > 0) && (
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', padding: '0.55rem 0.8rem', background: 'var(--bg-app)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
                  {preview.summary.categoriesToCreate.length > 0 && (
                    <div>
                      <strong>Auto-create Categories ({preview.summary.categoriesToCreate.length}):</strong>{' '}
                      {preview.summary.categoriesToCreate.join(', ')}
                    </div>
                  )}
                  {preview.summary.customersToCreate.length > 0 && (
                    <div>
                      <strong>Auto-create Customers ({preview.summary.customersToCreate.length}):</strong>{' '}
                      {preview.summary.customersToCreate.slice(0, 12).join(', ')}
                      {preview.summary.customersToCreate.length > 12 ? ` ... (+${preview.summary.customersToCreate.length - 12} more)` : ''}
                    </div>
                  )}
                </div>
              )}

              {/* Preview Filter Pills */}
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {([
                  ['all', `All (${preview.rows.length})`],
                  ['actionable', `Ready (${actionableCount})`],
                  ['warnings', `With Notes/Warnings (${preview.rows.filter((r) => r.warnings.length > 0).length})`],
                  ['skipped', `Skipped (${preview.summary.willSkip})`],
                  ['errors', `Errors (${preview.summary.errorCount})`],
                ] as Array<[PreviewFilter, string]>).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewFilter(id)}
                    style={{
                      padding: '0.3rem 0.7rem',
                      borderRadius: '999px',
                      border: '1px solid var(--border-medium)',
                      fontSize: '0.76rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      background: previewFilter === id ? 'var(--primary-600)' : 'var(--bg-app)',
                      color: previewFilter === id ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Preview Table */}
              <div style={{ overflowX: 'auto', maxHeight: '420px', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <thead style={{ position: 'sticky', top: 0, background: 'var(--bg-surface)', zIndex: 1 }}>
                    <tr style={{ borderBottom: '1px solid var(--border-medium)', textAlign: 'left' }}>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Line</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Action</th>
                      {preview.entityType === 'products' && (
                        <>
                          <th style={{ padding: '0.55rem 0.65rem' }}>SKU</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Name</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Category</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Price</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Stock</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Cost</th>
                        </>
                      )}
                      {preview.entityType === 'customers' && (
                        <>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Name</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Phone</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>City / State</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Address</th>
                        </>
                      )}
                      {preview.entityType === 'invoices' && (
                        <>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Inv #</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Date</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Customer</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Total</th>
                          <th style={{ padding: '0.55rem 0.65rem' }}>Status</th>
                        </>
                      )}
                      <th style={{ padding: '0.55rem 0.65rem' }}>Notes / Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPreviewRows.slice(0, 300).map((row: PreviewRowItem, idx) => {
                      const n = row.normalized as any;
                      const badgeColor =
                        row.action === 'create'
                          ? '#16a34a'
                          : row.action === 'update'
                          ? '#2563eb'
                          : row.action === 'rename_sku'
                          ? '#d97706'
                          : row.action === 'error'
                          ? '#dc2626'
                          : 'var(--text-muted)';

                      return (
                        <tr key={`${row.rowNumber}-${idx}`} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '0.45rem 0.65rem', color: 'var(--text-muted)' }}>#{row.rowNumber}</td>
                          <td style={{ padding: '0.45rem 0.65rem', fontWeight: 700, color: badgeColor, textTransform: 'uppercase', fontSize: '0.7rem' }}>
                            {row.action.replace('_', ' ')}
                          </td>
                          {preview.entityType === 'products' && (
                            <>
                              <td style={{ padding: '0.45rem 0.65rem', fontFamily: 'monospace' }}>{n.sku ?? n.rawCode}</td>
                              <td style={{ padding: '0.45rem 0.65rem', fontWeight: 600 }}>{n.name ?? n.rawName}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{n.categoryName || '—'}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{typeof n.sellingPrice === 'number' ? `₹${n.sellingPrice}` : '—'}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{n.stockQuantity ?? 0}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{n.purchasePrice !== null && n.purchasePrice !== undefined ? `₹${n.purchasePrice}` : '—'}</td>
                            </>
                          )}
                          {preview.entityType === 'customers' && (
                            <>
                              <td style={{ padding: '0.45rem 0.65rem', fontWeight: 600 }}>{n.name ?? n.rawName}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{n.phone || '—'}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{[n.city, n.state].filter(Boolean).join(', ') || '—'}</td>
                              <td style={{ padding: '0.45rem 0.65rem', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.addressLine1 || '—'}</td>
                            </>
                          )}
                          {preview.entityType === 'invoices' && (
                            <>
                              <td style={{ padding: '0.45rem 0.65rem', fontFamily: 'monospace', fontWeight: 600 }}>{n.invoiceNumber ?? n.rawInvNo}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{n.invoiceDateDisplay ?? n.rawDate}</td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>
                                {n.matchedCustomerName || '—'}
                                {n.willCreateCustomer && (
                                  <span style={{ marginLeft: '6px', fontSize: '0.68rem', color: '#2563eb' }}>(new)</span>
                                )}
                              </td>
                              <td style={{ padding: '0.45rem 0.65rem', fontWeight: 700 }}>
                                {typeof n.totalAmount === 'number' ? `₹${n.totalAmount.toLocaleString('en-IN')}` : n.rawTotal}
                              </td>
                              <td style={{ padding: '0.45rem 0.65rem' }}>{n.status || '—'}</td>
                            </>
                          )}
                          <td style={{ padding: '0.45rem 0.65rem', color: row.action === 'error' ? '#dc2626' : 'var(--text-muted)' }}>
                            {row.reason || (row.warnings.length > 0 ? row.warnings.join(' · ') : 'Ready')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredPreviewRows.length > 300 && (
                  <div style={{ padding: '0.6rem', textAlign: 'center', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    Showing first 300 of {filteredPreviewRows.length} rows — all {actionableCount} valid rows will be imported on commit.
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      ) : (
        /* Export Tab */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Card style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <strong style={{ fontSize: '0.92rem' }}>CSV Format &amp; Compatibility Preset</strong>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Export Excel-ready CSV with UTF-8 BOM, or Classic Semicolon (`;`) format compatible with Simple Invoice / third-party importers
              </div>
            </div>
            <select
              value={csvPreset}
              onChange={(e) => setCsvPreset(e.target.value as 'bizinvoice_full' | 'external_compatible')}
              style={inputStyle}
            >
              <option value="bizinvoice_full">BizInvoice Full Columns (Comma `,` — Excel Ready)</option>
              <option value="external_compatible">Classic Compatible (Semicolon `;` — Simple Invoice Format)</option>
            </select>
          </Card>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
            {[
              {
                key: 'products' as ExportEntityType,
                title: 'Products & Price List',
                count: `${productCount} items`,
                desc: 'SKUs, product names, descriptions, categories, selling prices, purchase costs, tax rates, and stock levels.',
                Icon: Package,
                color: '#b45309',
              },
              {
                key: 'customers' as ExportEntityType,
                title: 'Customers Directory',
                count: `${customerCount} contacts`,
                desc: 'Customer names, GSTIN/tax numbers, billing addresses, cities, states, PIN codes, phone numbers, and notes.',
                Icon: Users,
                color: '#15803d',
              },
              {
                key: 'invoices' as ExportEntityType,
                title: 'Sales & Invoices Ledger',
                count: `${invoiceCount} invoices`,
                desc: 'Invoice numbers, dates, statuses, customer details, totals, amounts paid, and outstanding balances.',
                Icon: FileText,
                color: '#2563eb',
              },
              {
                key: 'categories' as ExportEntityType,
                title: 'Product Categories',
                count: `${categoryCount} categories`,
                desc: 'Category names, descriptions, colors, and active product counts.',
                Icon: Layers,
                color: '#ea580c',
              },
            ].map(({ key, title, count, desc, Icon, color }) => (
              <Card key={key} style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.9rem' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      <Icon size={20} color={color} />
                      <strong style={{ fontSize: '0.96rem' }}>{title}</strong>
                    </div>
                    <Badge variant="info">{count}</Badge>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{desc}</p>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <Button
                    variant="primary"
                    icon={<FileSpreadsheet size={14} />}
                    disabled={exportingKey === `${key}:csv`}
                    onClick={() => handleExport(key, 'csv')}
                    style={{ flex: 1 }}
                  >
                    {exportingKey === `${key}:csv` ? 'Exporting...' : 'Export CSV'}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<FileJson size={14} />}
                    disabled={exportingKey === `${key}:json`}
                    onClick={() => handleExport(key, 'json')}
                  >
                    JSON
                  </Button>
                </div>
              </Card>
            ))}

            {/* Complete Portable JSON Bundle */}
            <Card
              style={{
                padding: '1.15rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.9rem',
                border: '1px solid color-mix(in srgb, var(--primary-500) 40%, var(--border-subtle))',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    <Database size={20} color="var(--primary-500)" />
                    <strong style={{ fontSize: '0.96rem' }}>Complete Business Data Export</strong>
                  </div>
                  <Badge variant="success">Full JSON</Badge>
                </div>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Downloads your business profile, categories, products, customers, and complete line-item &amp; payment invoice records in one portable JSON archive.
                </p>
              </div>
              <Button
                variant="primary"
                icon={<Download size={14} />}
                disabled={exportingKey === 'all:json'}
                onClick={() => handleExport('all', 'json')}
              >
                {exportingKey === 'all:json' ? 'Preparing Archive...' : 'Download Full Business JSON'}
              </Button>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};

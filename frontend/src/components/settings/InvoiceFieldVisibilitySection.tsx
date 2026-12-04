import React, { useState } from 'react';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Eye, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import {
  useInvoiceSettingsStore,
  type InvoiceFieldSettings,
} from '../../store/invoiceSettings.store';
import { InvoiceDocument } from '../invoices/InvoiceDocument';
import type { InvoiceRecord } from '../../store/invoice.store';

interface FieldMeta {
  key: keyof InvoiceFieldSettings;
  label: string;
  required?: boolean;
}

const FIELD_GROUPS: Array<{ title: string; fields: FieldMeta[] }> = [
  {
    title: 'Customer Information',
    fields: [
      { key: 'customerName', label: 'Customer Name', required: true },
      { key: 'customerPhone', label: 'Phone Number' },
      { key: 'customerGstin', label: 'GSTIN / Tax ID' },
      { key: 'billingAddress', label: 'Billing Address' },
      { key: 'shippingAddress', label: 'Shipping Address' },
    ],
  },
  {
    title: 'Invoice Details',
    fields: [
      { key: 'invoiceNumber', label: 'Invoice Number', required: true },
      { key: 'invoiceDate', label: 'Invoice Date', required: true },
      { key: 'dueDate', label: 'Due Date' },
      { key: 'purchaseOrder', label: 'Purchase Order Number' },
      { key: 'paymentMethod', label: 'Payment Method' },
      { key: 'salesperson', label: 'Salesperson' },
    ],
  },
  {
    title: 'Invoice Items',
    fields: [
      { key: 'itemName', label: 'Item Name', required: true },
      { key: 'itemDescription', label: 'Description' },
      { key: 'quantity', label: 'Quantity', required: true },
      { key: 'units', label: 'Units' },
      { key: 'unitPrice', label: 'Unit Price', required: true },
      { key: 'discount', label: 'Item Discount' },
      { key: 'taxPercent', label: 'Tax Percentage (GST %)' },
      { key: 'taxAmount', label: 'Tax Amount' },
      { key: 'subtotal', label: 'Subtotal', required: true },
      { key: 'total', label: 'Grand Total', required: true },
    ],
  },
  {
    title: 'Additional Information',
    fields: [
      { key: 'invoiceDiscount', label: 'Invoice Discount' },
      { key: 'shipment', label: 'Shipment / Delivery Charge' },
      { key: 'stampDuty', label: 'Stamp Duty' },
      { key: 'message', label: 'Customer Message' },
      { key: 'additionalNotes', label: 'Additional Notes' },
      { key: 'previousBalance', label: 'Previous Balance' },
    ],
  },
];

const SAMPLE_PREVIEW_INVOICE: InvoiceRecord = {
  id: 'preview-sample',
  invoiceNumber: 'INV-0042',
  createdAt: new Date().toISOString(),
  invoiceDate: '26-11-2026',
  dueDate: '11-12-2026',
  status: 'PARTIALLY_PAID',
  notes: 'Thank you for your business!',
  customerName: 'MALABAR COMMERCIAL CORP',
  customerPhone: '+91 98471 55500',
  customerTaxId: '32AABCM1234F1Z2',
  billingAddress: '2nd Floor, Trade Centre, Main Road',
  billingCity: 'Edappal',
  billingState: 'Kerala',
  billingPincode: '679576',
  shippingRecipient: 'MALABAR WAREHOUSE',
  shippingPhone: '+91 98471 55501',
  shippingAddress: 'NH-66 Industrial Estate',
  shippingCity: 'Kuttippuram',
  shippingState: 'Kerala',
  shippingPincode: '679571',
  carrier: 'Blue Dart',
  trackingNumber: 'BD-994821',
  shippingCharge: 250,
  purchaseOrder: 'PO-2026-88',
  salesperson: 'Rahul K.',
  paymentMethod: 'UPI',
  stampDuty: 50,
  previousBalance: 1200,
  items: [
    {
      id: 'item-1',
      name: 'ACP Front Signage Board',
      description: '4ft x 12ft backlit LED ACP board',
      units: 'pcs',
      quantity: 2,
      unitPrice: 4500,
      taxRate: 18,
      discountType: 'FLAT',
      discountValue: 500,
      lineTotal: 10030,
    },
  ],
  subtotal: 10030,
  lineDiscountAmount: 500,
  invoiceDiscountType: 'FLAT',
  invoiceDiscountValue: 200,
  invoiceDiscountAmount: 200,
  taxAmount: 1530,
  totalAmount: 10080,
  amountPaid: 5000,
  amountDue: 5080,
  payments: [],
};

export const InvoiceFieldVisibilitySection: React.FC = () => {
  const { fieldSettings, updateField, saveSettings, resetDefaults, isSaving } =
    useInvoiceSettingsStore();
  const [showPreview, setShowPreview] = useState(true);

  const handleSave = async () => {
    try {
      await saveSettings();
      toast.success('Invoice field visibility settings saved to database');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save invoice settings');
    }
  };

  const handleReset = async () => {
    try {
      await resetDefaults();
      toast.info('Invoice field visibility reset to defaults');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to reset settings');
    }
  };

  return (
    <Card
      title="Customize Invoice Fields & Visibility"
      action={
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Eye size={14} />}
            onClick={() => setShowPreview(!showPreview)}
          >
            {showPreview ? 'Hide Preview' : 'Live Preview'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<RotateCcw size={14} />}
            onClick={handleReset}
          >
            Reset
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            icon={<Save size={14} />}
            isLoading={isSaving}
            onClick={handleSave}
          >
            Save Invoice Settings
          </Button>
        </div>
      }
    >
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
        Control which fields appear in the <strong>Invoice Form</strong> and on the{' '}
        <strong>Printed Invoice / PDF</strong>. Hiding a field preserves all existing data.
      </p>

      <div
        className="invoice-visibility-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: showPreview ? 'minmax(340px, 440px) minmax(0, 1fr)' : '1fr',
          gap: '1.25rem',
          alignItems: 'start',
        }}
      >
        {/* Field Visibility Matrix */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {FIELD_GROUPS.map((group) => (
            <div
              key={group.title}
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                background: 'var(--bg-app)',
              }}
            >
              <div
                style={{
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-surface)',
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'grid',
                  gridTemplateColumns: '1fr 64px 72px',
                  alignItems: 'center',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <SlidersHorizontal size={13} color="var(--primary-400)" />
                  {group.title}
                </span>
                <span style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Form</span>
                <span style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Print/PDF</span>
              </div>

              <div>
                {group.fields.map((f) => {
                  const rule = fieldSettings[f.key];
                  return (
                    <div
                      key={f.key}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 64px 72px',
                        alignItems: 'center',
                        padding: '0.45rem 0.75rem',
                        borderBottom: '1px solid var(--border-subtle)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <span style={{ color: 'var(--text-primary)' }}>
                        {f.label}
                        {f.required && (
                          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginLeft: '6px' }}>
                            (Required)
                          </span>
                        )}
                      </span>
                      <div style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={rule.form}
                          disabled={f.required}
                          onChange={(e) => updateField(f.key, 'form', e.target.checked)}
                          aria-label={`${f.label} in form`}
                        />
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={rule.print}
                          disabled={f.required}
                          onChange={(e) => updateField(f.key, 'print', e.target.checked)}
                          aria-label={`${f.label} in print`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Live Invoice Preview */}
        {showPreview && (
          <div
            style={{
              border: '1px solid var(--border-medium)',
              borderRadius: 'var(--radius-md)',
              background: '#e5e7eb',
              padding: '1rem',
              maxHeight: '820px',
              overflowY: 'auto',
            }}
          >
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#374151', marginBottom: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Live Print & PDF Preview (Updates Automatically)
            </div>
            <InvoiceDocument invoice={SAMPLE_PREVIEW_INVOICE} />
          </div>
        )}
      </div>
    </Card>
  );
};


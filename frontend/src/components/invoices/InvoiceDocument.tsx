import React from 'react';
import type { InvoiceRecord } from '../../store/invoice.store';
import {
  Printer,
  Truck,
  Building2,
  CreditCard
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { useInvoiceThemeStore } from '../../store/invoiceTheme.store';
import { useInvoiceSettingsStore } from '../../store/invoiceSettings.store';

interface InvoiceDocumentProps {
  invoice: InvoiceRecord;
  onClose?: () => void;
  onRecordPayment?: () => void;
  onCustomizeTheme?: () => void;
}

export const InvoiceDocument: React.FC<InvoiceDocumentProps> = ({
  invoice,
  onClose,
  onRecordPayment,
}) => {
  const { themeConfig } = useInvoiceThemeStore();
  const { fieldSettings } = useInvoiceSettingsStore();
  const showShipTo = themeConfig.showShippingAddress && fieldSettings.shippingAddress.print;
  const showTaxCol = themeConfig.showTaxDetails && (fieldSettings.taxPercent.print || fieldSettings.taxAmount.print);

  const handlePrint = () => {
    const el = document.getElementById('printable-invoice');
    if (!el) { window.print(); return; }

    // Collect all <style> and <link rel="stylesheet"> from the current page
    const styleSheets = Array.from(document.styleSheets)
      .map(ss => {
        try {
          return Array.from(ss.cssRules).map(r => r.cssText).join('\n');
        } catch { return ''; }
      })
      .join('\n');

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) { window.print(); return; }

    printWindow.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>Invoice ${invoice.invoiceNumber}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 10mm 12mm;
      background: #ffffff;
      color: #111827;
      font-family: system-ui, -apple-system, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    @page { size: A4 portrait; margin: 10mm 12mm; }
    ${styleSheets}
  </style>
</head>
<body>
${el.outerHTML}
</body>
</html>`);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 600);
  };

  const isPaid = invoice.status === 'PAID';
  const isPartial = invoice.status === 'PARTIALLY_PAID';

  const primaryColor = themeConfig.primaryColor || '#a81c1c';
  const tmpl = themeConfig.template || 'modern';

  // Dynamic UPI URL for QR Code
  const upiQrUrl = themeConfig.upiId
    ? `https://api.qrserver.com/v1/create-qr-code/?size=130x130&margin=2&data=${encodeURIComponent(
        `upi://pay?pa=${themeConfig.upiId}&pn=${encodeURIComponent(themeConfig.companyName)}&am=${invoice.totalAmount}&cu=INR`
      )}`
    : null;

  // Font family helper
  const getFontFamily = () => {
    switch (themeConfig.fontFamily) {
      case 'serif':
        return 'Georgia, Cambria, "Times New Roman", Times, serif';
      case 'mono':
        return '"JetBrains Mono", Consolas, "Courier New", monospace';
      default:
        return 'var(--font-sans, system-ui, -apple-system, sans-serif)';
    }
  };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', fontFamily: getFontFamily() }}>
        {/* Action Toolbar (Hidden during print) */}
        <div
          className="no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            padding: '0.75rem 1rem',
            background: 'var(--bg-card)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-medium)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Badge variant={isPaid ? 'success' : isPartial ? 'warning' : 'primary'}>
              {invoice.status}
            </Badge>
            <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Invoice #{invoice.invoiceNumber}
            </span>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              • {invoice.customerName}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {!isPaid && onRecordPayment && (
              <Button variant="primary" icon={<CreditCard size={15} />} onClick={onRecordPayment}>
                Record Payment
              </Button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.45rem 1.1rem',
                borderRadius: 'var(--radius-sm)',
                background: `linear-gradient(135deg, ${primaryColor}, color-mix(in srgb, ${primaryColor} 80%, black))`,
                border: 'none',
                color: '#ffffff',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(0, 0, 0, 0.25)',
              }}
            >
              <Printer size={15} />
              <span>Print / Download PDF</span>
            </button>

            {onClose && (
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            )}
          </div>
        </div>

        {/* Printable Invoice Container */}
        <div
          id="printable-invoice"
          style={{
            backgroundColor: '#ffffff',
            color: '#111827',
            padding: tmpl === 'compact' ? '1.5rem' : '2.5rem',
            borderRadius: tmpl === 'classic' ? '0px' : 'var(--radius-lg, 8px)',
            border: tmpl === 'classic' ? `3px double ${primaryColor}` : '1px solid #e5e7eb',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            gap: tmpl === 'compact' ? '1.25rem' : '1.75rem',
            minHeight: '800px',
            position: 'relative',
          }}
        >
          {/* ── Document Header ── */}
          {tmpl === 'bold_crimson' ? (
            /* Bold Banner Header Template */
            <div
              style={{
                background: primaryColor,
                color: '#ffffff',
                margin: '-2.5rem -2.5rem 0.5rem -2.5rem',
                padding: '1.75rem 2rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '1.5rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
                {themeConfig.showLogo && themeConfig.logoUrl && (
                  <img
                    src={themeConfig.logoUrl}
                    alt="Company Logo"
                    style={{
                      maxHeight: '65px',
                      maxWidth: `${themeConfig.logoWidth}px`,
                      objectFit: 'contain',
                      background: '#ffffff',
                      padding: '4px',
                      borderRadius: '6px',
                    }}
                  />
                )}
                <div>
                  <h1 style={{ fontSize: '1.65rem', fontWeight: 800, margin: 0, color: '#ffffff', letterSpacing: '-0.01em' }}>
                    {themeConfig.companyName}
                  </h1>
                  {themeConfig.tagline && (
                    <p style={{ fontSize: '0.8rem', color: 'rgba(255, 255, 255, 0.85)', margin: '2px 0 0 0' }}>
                      {themeConfig.tagline}
                    </p>
                  )}
                  <div style={{ fontSize: '0.75rem', color: 'rgba(255, 255, 255, 0.9)', marginTop: '4px' }}>
                    {themeConfig.addressLine1}, {themeConfig.addressLine2}
                  </div>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span
                  style={{
                    background: 'rgba(255, 255, 255, 0.2)',
                    padding: '3px 10px',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                  }}
                >
                  {invoice.documentType === 'QUOTATION'
                    ? 'QUOTATION'
                    : invoice.documentType === 'PROFORMA'
                    ? 'PROFORMA INVOICE'
                    : invoice.documentType === 'CREDIT_INVOICE'
                    ? 'CREDIT INVOICE'
                    : themeConfig.invoiceTitle || 'TAX INVOICE'}
                </span>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '6px', color: '#ffffff' }}>
                  #{invoice.invoiceNumber}
                </div>
                <div style={{ fontSize: '0.78rem', opacity: 0.9, marginTop: '2px' }}>
                  Date: <strong>{invoice.invoiceDate}</strong> | Due: <strong>{invoice.dueDate}</strong>
                </div>
              </div>
            </div>
          ) : (
            /* Modern, Classic, Minimalist Header Template */
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: tmpl === 'classic' ? `2px solid ${primaryColor}` : '2px solid #f3f4f6',
                paddingBottom: '1.5rem',
                flexWrap: 'wrap',
                gap: '1.5rem',
              }}
            >
              {/* Company Info & Logo */}
              <div style={{ flex: 1, minWidth: '260px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1rem',
                    marginBottom: '0.5rem',
                    flexDirection: themeConfig.logoPosition === 'center' ? 'column' : 'row',
                  }}
                >
                  {themeConfig.showLogo && themeConfig.logoUrl ? (
                    <img
                      src={themeConfig.logoUrl}
                      alt="Company Logo"
                      style={{
                        maxHeight: '65px',
                        maxWidth: `${themeConfig.logoWidth}px`,
                        objectFit: 'contain',
                        borderRadius: '4px',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '6px',
                        background: primaryColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fff',
                      }}
                    >
                      <Building2 size={20} />
                    </div>
                  )}

                  <div>
                    <h2 style={{ fontSize: '1.4rem', margin: 0, fontWeight: 800, color: '#111827' }}>
                      {themeConfig.companyName}
                    </h2>
                    {themeConfig.tagline && (
                      <p style={{ fontSize: '0.78rem', color: '#6b7280', margin: '2px 0 0 0', fontWeight: 500 }}>
                        {themeConfig.tagline}
                      </p>
                    )}
                  </div>
                </div>

                <div style={{ fontSize: '0.8rem', color: '#4b5563', lineHeight: 1.45, marginTop: '0.35rem' }}>
                  <div>{themeConfig.addressLine1}</div>
                  <div>{themeConfig.addressLine2}</div>
                  <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                    {themeConfig.phone && <span>Ph: <strong>{themeConfig.phone}</strong></span>}
                    {themeConfig.email && <span>Email: <strong>{themeConfig.email}</strong></span>}
                  </div>
                  {themeConfig.taxId && (
                    <div style={{ marginTop: '0.2rem', color: primaryColor, fontWeight: 600 }}>
                      GSTIN / Tax ID: <strong>{themeConfig.taxId}</strong>
                      {themeConfig.panNumber && <span> • PAN: <strong>{themeConfig.panNumber}</strong></span>}
                    </div>
                  )}
                </div>
              </div>

              {/* Invoice Meta */}
              <div style={{ textAlign: 'right', minWidth: '200px' }}>
                <span
                  style={{
                    fontSize: '0.75rem',
                    letterSpacing: '0.08em',
                    fontWeight: 800,
                    color: primaryColor,
                    textTransform: 'uppercase',
                    background: `color-mix(in srgb, ${primaryColor} 12%, transparent)`,
                    padding: '3px 10px',
                    borderRadius: '4px',
                    display: 'inline-block',
                    marginBottom: '0.35rem',
                  }}
                >
                  {invoice.documentType === 'QUOTATION'
                    ? 'QUOTATION'
                    : invoice.documentType === 'PROFORMA'
                    ? 'PROFORMA INVOICE'
                    : invoice.documentType === 'CREDIT_INVOICE'
                    ? 'CREDIT INVOICE'
                    : themeConfig.invoiceTitle || 'TAX INVOICE'}
                </span>

                <h1 style={{ fontSize: '1.85rem', color: '#111827', margin: '0.15rem 0', fontWeight: 800 }}>
                  #{invoice.invoiceNumber}
                </h1>

                <div style={{ fontSize: '0.82rem', color: '#4b5563', display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                  <div>Invoice Date: <strong style={{ color: '#111827' }}>{invoice.invoiceDate}</strong></div>
                  {fieldSettings.dueDate.print && invoice.dueDate && (
                    <div>Payment Due: <strong style={{ color: '#111827' }}>{invoice.dueDate}</strong></div>
                  )}
                  {fieldSettings.purchaseOrder.print && invoice.purchaseOrder && (
                    <div>PO Ref: <strong style={{ color: '#111827' }}>{invoice.purchaseOrder}</strong></div>
                  )}
                  {fieldSettings.paymentMethod.print && invoice.paymentMethod && (
                    <div>Payment Mode: <strong style={{ color: '#111827' }}>{invoice.paymentMethod}</strong></div>
                  )}
                  {fieldSettings.salesperson.print && invoice.salesperson && (
                    <div>Salesperson: <strong style={{ color: '#111827' }}>{invoice.salesperson}</strong></div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── Addresses Grid: Bill To & Ship To ── */}
          <div style={{ display: 'grid', gridTemplateColumns: showShipTo ? '1fr 1fr' : '1fr', gap: '1.5rem' }}>
            {/* Bill To */}
            <div
              style={{
                padding: '1rem',
                backgroundColor: '#f9fafb',
                borderRadius: '6px',
                border: tmpl === 'classic' ? '1px solid #d1d5db' : '1px solid #e5e7eb',
                borderLeft: `3px solid ${primaryColor}`,
              }}
            >
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Billed To (Customer)
              </span>
              <h3 style={{ fontSize: '1.05rem', marginTop: '0.25rem', marginBottom: '0.25rem', fontWeight: 700, color: '#111827' }}>
                {invoice.customerName}
              </h3>
              {fieldSettings.customerGstin.print && invoice.customerTaxId && (
                <p style={{ fontSize: '0.78rem', color: '#4b5563', marginBottom: '0.35rem' }}>
                  GSTIN / Tax ID: <strong>{invoice.customerTaxId}</strong>
                </p>
              )}
              {fieldSettings.billingAddress.print && (
                <>
                  {invoice.billingAddress && (
                    <p style={{ fontSize: '0.82rem', color: '#4b5563', margin: 0, lineHeight: 1.4 }}>
                      {invoice.billingAddress}
                    </p>
                  )}
                  {(invoice.billingCity || invoice.billingState) && (
                    <p style={{ fontSize: '0.82rem', color: '#4b5563', margin: 0 }}>
                      {invoice.billingCity}, {invoice.billingState} {invoice.billingPincode}
                    </p>
                  )}
                </>
              )}
              {fieldSettings.customerPhone.print && invoice.customerPhone && (
                <p style={{ fontSize: '0.82rem', color: '#4b5563', marginTop: '0.25rem' }}>
                  Contact: <strong>{invoice.customerPhone}</strong>
                </p>
              )}
            </div>

            {/* Ship To (Optional) */}
            {showShipTo && (
              <div
                style={{
                  padding: '1rem',
                  backgroundColor: '#f9fafb',
                  borderRadius: '6px',
                  border: tmpl === 'classic' ? '1px solid #d1d5db' : '1px solid #e5e7eb',
                  borderLeft: '3px solid #6b7280',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Shipped To (Dispatch Destination)
                  </span>
                  <Truck size={14} color="#6b7280" />
                </div>
                <h3 style={{ fontSize: '1.05rem', marginTop: '0.25rem', marginBottom: '0.25rem', fontWeight: 700, color: '#111827' }}>
                  {invoice.shippingRecipient || invoice.customerName}
                </h3>
                <p style={{ fontSize: '0.82rem', color: '#4b5563', margin: 0, lineHeight: 1.4 }}>
                  {invoice.shippingAddress || invoice.billingAddress || 'Same as billing address'}
                </p>
                {(invoice.shippingCity || invoice.shippingState) && (
                  <p style={{ fontSize: '0.82rem', color: '#4b5563', margin: 0 }}>
                    {invoice.shippingCity}, {invoice.shippingState} {invoice.shippingPincode}
                  </p>
                )}
                {invoice.shippingPhone && (
                  <p style={{ fontSize: '0.82rem', color: '#4b5563', marginTop: '0.25rem' }}>
                    Contact: <strong>{invoice.shippingPhone}</strong>
                  </p>
                )}
                {(invoice.carrier || invoice.trackingNumber) && (
                  <div
                    style={{
                      marginTop: '0.45rem',
                      paddingTop: '0.35rem',
                      borderTop: '1px dashed #d1d5db',
                      fontSize: '0.75rem',
                      color: '#6b7280',
                    }}
                  >
                    {invoice.carrier && <span>Carrier: <strong>{invoice.carrier}</strong> </span>}
                    {invoice.trackingNumber && <span>• Docket: <strong>{invoice.trackingNumber}</strong></span>}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Line Items Table ── */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr
                  style={{
                    backgroundColor: tmpl === 'bold_crimson' ? primaryColor : '#f3f4f6',
                    color: tmpl === 'bold_crimson' ? '#ffffff' : '#374151',
                    borderBottom: `2px solid ${primaryColor}`,
                    fontSize: '0.78rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                  }}
                >
                  <th style={{ padding: '0.65rem 0.5rem', width: '40px' }}>#</th>
                  <th style={{ padding: '0.65rem 0.5rem' }}>Item Description</th>
                  <th style={{ padding: '0.65rem 0.5rem', textAlign: 'center', width: '70px' }}>Qty</th>
                  <th style={{ padding: '0.65rem 0.5rem', textAlign: 'right', width: '110px' }}>Rate (₹)</th>
                  {fieldSettings.discount.print && (
                    <th style={{ padding: '0.65rem 0.5rem', textAlign: 'right', width: '80px' }}>Disc</th>
                  )}
                  {showTaxCol && (
                    <th style={{ padding: '0.65rem 0.5rem', textAlign: 'right', width: '80px' }}>GST</th>
                  )}
                  <th style={{ padding: '0.65rem 0.5rem', textAlign: 'right', width: '120px' }}>Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item, idx) => (
                  <tr
                    key={item.id}
                    style={{
                      borderBottom: '1px solid #e5e7eb',
                      fontSize: '0.84rem',
                      backgroundColor: idx % 2 === 0 ? '#ffffff' : '#fafafa',
                    }}
                  >
                    <td style={{ padding: '0.75rem 0.5rem', color: '#6b7280' }}>{idx + 1}</td>
                    <td style={{ padding: '0.75rem 0.5rem' }}>
                      <div style={{ fontWeight: 700, color: '#111827' }}>{item.name}</div>
                      {fieldSettings.itemDescription.print && item.description && (
                        <div style={{ fontSize: '0.75rem', color: '#6b7280', marginTop: '2px' }}>
                          {item.description}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '0.75rem 0.5rem', textAlign: 'center', fontWeight: 600 }}>
                      {item.quantity} {fieldSettings.units.print ? (item.units || '') : ''}
                    </td>
                    <td style={{ padding: '0.75rem 0.5rem', textAlign: 'right' }}>
                      ₹{item.unitPrice.toFixed(2)}
                    </td>
                    {fieldSettings.discount.print && (
                      <td style={{ padding: '0.75rem 0.5rem', textAlign: 'right', color: '#6b7280' }}>
                        {item.discountValue > 0
                          ? item.discountType === 'PERCENTAGE'
                            ? `${item.discountValue}%`
                            : `₹${item.discountValue}`
                          : '—'}
                      </td>
                    )}
                    {showTaxCol && (
                      <td style={{ padding: '0.75rem 0.5rem', textAlign: 'right', color: '#6b7280' }}>
                        {item.taxRate > 0 ? `${item.taxRate}%` : '0%'}
                      </td>
                    )}
                    <td style={{ padding: '0.75rem 0.5rem', textAlign: 'right', fontWeight: 700, color: '#111827' }}>
                      ₹{item.lineTotal.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ── Financial Totals & Bank / Notes Row ── */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '2rem' }}>
            {/* Left Column: Bank Details, UPI QR Code, Notes */}
            <div style={{ flex: 1, minWidth: '280px', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Bank Details & Scan-to-pay QR */}
              {themeConfig.showBankDetails && (
                <div
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '6px',
                    border: '1px solid #e5e7eb',
                    backgroundColor: '#f9fafb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                  }}
                >
                  <div style={{ fontSize: '0.78rem', color: '#374151', lineHeight: 1.5 }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Bank Payment Details
                    </span>
                    <div style={{ fontWeight: 700, color: '#111827', marginTop: '2px' }}>
                      Bank: {themeConfig.bankName}
                    </div>
                    <div>A/C Name: <strong>{themeConfig.accountName}</strong></div>
                    <div>A/C No: <strong>{themeConfig.accountNumber}</strong></div>
                    <div>IFSC Code: <strong>{themeConfig.ifscCode}</strong></div>
                    {themeConfig.upiId && (
                      <div style={{ color: primaryColor, fontWeight: 600, marginTop: '2px' }}>
                        UPI VPA: <strong>{themeConfig.upiId}</strong>
                      </div>
                    )}
                  </div>

                  {/* UPI QR Code */}
                  {themeConfig.showUpiQr && upiQrUrl && (
                    <div style={{ textAlign: 'center', flexShrink: 0 }}>
                      <img
                        src={upiQrUrl}
                        alt="UPI Payment QR Code"
                        style={{
                          width: '95px',
                          height: '95px',
                          borderRadius: '4px',
                          border: '1px solid #d1d5db',
                          background: '#ffffff',
                          padding: '2px',
                        }}
                      />
                      <span style={{ fontSize: '0.65rem', color: '#6b7280', display: 'block', marginTop: '2px', fontWeight: 600 }}>
                        Scan to Pay UPI
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Notes */}
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Terms & Conditions
                </span>
                <p
                  style={{
                    fontSize: '0.76rem',
                    color: '#4b5563',
                    marginTop: '0.25rem',
                    whiteSpace: 'pre-line',
                    lineHeight: 1.45,
                  }}
                >
                  {themeConfig.termsAndConditions || invoice.notes || 'Payment is requested within the due date.'}
                </p>
              </div>

              {/* Payment History Log */}
              {themeConfig.showPaymentHistory && invoice.payments && invoice.payments.length > 0 && (
                <div>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Payment Receipts Recorded
                  </span>
                  <div style={{ marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    {invoice.payments.map((p) => (
                      <div
                        key={p.id}
                        style={{
                          padding: '0.4rem 0.65rem',
                          backgroundColor: '#f0fdf4',
                          borderRadius: '4px',
                          border: '1px solid #bbf7d0',
                          fontSize: '0.75rem',
                          display: 'flex',
                          justifyContent: 'space-between',
                          color: '#166534',
                        }}
                      >
                        <span>
                          {p.paymentDate} • <strong>{p.paymentMethod}</strong> {p.referenceNumber ? `(${p.referenceNumber})` : ''}
                        </span>
                        <span style={{ fontWeight: 700 }}>
                          +₹{p.amount.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Financial Breakdown Totals Box */}
            <div
              style={{
                width: '100%',
                maxWidth: '320px',
                backgroundColor: '#f9fafb',
                padding: '1.25rem',
                borderRadius: '8px',
                border: '1px solid #e5e7eb',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.55rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#4b5563' }}>
                <span>Subtotal:</span>
                <span style={{ fontWeight: 600, color: '#111827' }}>₹{invoice.subtotal.toFixed(2)}</span>
              </div>

              {fieldSettings.discount.print && invoice.lineDiscountAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#dc2626' }}>
                  <span>Item Discounts:</span>
                  <span>-₹{invoice.lineDiscountAmount.toFixed(2)}</span>
                </div>
              )}

              {fieldSettings.invoiceDiscount.print && invoice.invoiceDiscountAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#dc2626' }}>
                  <span>Invoice Discount:</span>
                  <span>-₹{invoice.invoiceDiscountAmount.toFixed(2)}</span>
                </div>
              )}

              {fieldSettings.taxAmount.print && invoice.taxAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#4b5563' }}>
                  <span>Estimated Tax (GST):</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>+₹{invoice.taxAmount.toFixed(2)}</span>
                </div>
              )}

              {fieldSettings.shipment.print && invoice.shippingCharge > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#4b5563' }}>
                  <span>Shipping & Delivery:</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>+₹{invoice.shippingCharge.toFixed(2)}</span>
                </div>
              )}

              {fieldSettings.stampDuty.print && (invoice.stampDuty ?? 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#4b5563' }}>
                  <span>Stamp Duty:</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>+₹{(invoice.stampDuty ?? 0).toFixed(2)}</span>
                </div>
              )}

              {fieldSettings.previousBalance.print && (invoice.previousBalance ?? 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#4b5563' }}>
                  <span>Previous Balance:</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>₹{(invoice.previousBalance ?? 0).toFixed(2)}</span>
                </div>
              )}

              {/* Total Amount */}
              <div
                style={{
                  marginTop: '0.35rem',
                  paddingTop: '0.65rem',
                  borderTop: `2px solid ${primaryColor}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                }}
              >
                <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#111827' }}>Total Amount:</span>
                <span style={{ fontSize: '1.3rem', fontWeight: 800, color: primaryColor }}>
                  ₹{invoice.totalAmount.toFixed(2)}
                </span>
              </div>

              {/* Amount Paid */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#16a34a' }}>
                <span>Amount Paid:</span>
                <span style={{ fontWeight: 700 }}>
                  ₹{(invoice.amountPaid || 0).toFixed(2)}
                </span>
              </div>

              {/* Balance Due */}
              <div
                style={{
                  paddingTop: '0.45rem',
                  borderTop: '1px dashed #d1d5db',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                }}
              >
                <span style={{ fontSize: '0.9rem', fontWeight: 700, color: '#111827' }}>Balance Due:</span>
                <span
                  style={{
                    fontSize: '1.25rem',
                    fontWeight: 800,
                    color: invoice.amountDue <= 0 ? '#16a34a' : '#d97706',
                  }}
                >
                  ₹{(invoice.amountDue || 0).toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* ── Signatory Box & Footer Note ── */}
          <div
            style={{
              marginTop: 'auto',
              paddingTop: '1.5rem',
              borderTop: '1px solid #e5e7eb',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              flexWrap: 'wrap',
              gap: '1.5rem',
            }}
          >
            <div style={{ fontSize: '0.75rem', color: '#6b7280', maxWidth: '400px' }}>
              <p style={{ margin: 0, fontStyle: 'italic' }}>
                {themeConfig.footerNote || 'Thank you for your business!'}
              </p>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.7rem' }}>
                This is a computer generated invoice and requires no physical seal if digitally authenticated.
              </p>
            </div>

            {themeConfig.showSignature && (
              <div style={{ textAlign: 'center', minWidth: '180px' }}>
                <div style={{ height: '45px', borderBottom: '1px solid #374151', marginBottom: '4px' }} />
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#111827', display: 'block' }}>
                  {themeConfig.signatureTitle || 'Authorized Signatory'}
                </span>
                <span style={{ fontSize: '0.68rem', color: '#6b7280' }}>
                  {themeConfig.companyName}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

import React, { useEffect } from 'react';
import type { InvoiceRecord } from '../../store/invoice.store';
import { InvoiceDocument } from './InvoiceDocument';
import { printInvoiceElement } from '../../utils/print';
import { X, Printer } from 'lucide-react';

interface InvoicePrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: InvoiceRecord | null;
  autoPrint?: boolean;
  onRecordPayment?: () => void;
}

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({
  isOpen,
  onClose,
  invoice,
  autoPrint = false,
  onRecordPayment,
}) => {
  useEffect(() => {
    if (!isOpen || !invoice) return;
    if (autoPrint) {
      const timer = setTimeout(() => {
        printInvoiceElement(invoice.invoiceNumber);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isOpen, invoice, autoPrint]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !invoice) return null;

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1050,
        backgroundColor: 'rgba(0,0,0,0.75)',
        backdropFilter: 'blur(5px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '1rem', overflowY: 'auto',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          width: '100%', maxWidth: '960px', maxHeight: '94vh',
          background: 'var(--bg-app)',
          borderRadius: 'var(--radius-lg, 8px)',
          border: '1px solid var(--border-medium)',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '0.65rem 1.25rem',
            background: 'var(--bg-card)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Invoice Preview — {invoice.invoiceNumber}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => printInvoiceElement(invoice.invoiceNumber)}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 14px', borderRadius: '6px',
                background: '#a81c1c', color: '#fff',
                border: 'none', cursor: 'pointer',
                fontSize: '0.82rem', fontWeight: 600,
              }}
            >
              <Printer size={15} />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'none', border: 'none',
                color: 'var(--text-muted)', cursor: 'pointer',
                display: 'flex', alignItems: 'center', padding: '4px',
              }}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Scrollable document area */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem', background: '#f3f4f6' }}>
          <InvoiceDocument
            invoice={invoice}
            onClose={onClose}
            onRecordPayment={onRecordPayment}
          />
        </div>
      </div>
    </div>
  );
};


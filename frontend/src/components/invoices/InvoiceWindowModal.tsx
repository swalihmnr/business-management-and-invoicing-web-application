import React, { useEffect } from 'react';
import { FileText } from 'lucide-react';
import { InvoiceEditor } from './InvoiceEditor';
import { type InvoiceRecord, type DocumentType } from '../../store/invoice.store';

interface InvoiceWindowModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoiceToEdit?: InvoiceRecord | null;
  documentType?: DocumentType;
  onSaved?: (invoice: InvoiceRecord) => void;
  onSavedAndPrint?: (invoice: InvoiceRecord) => void;
}

const DOC_TYPE_TITLES: Record<DocumentType, string> = {
  INVOICE: 'Invoice',
  QUOTATION: 'Quotation',
  PROFORMA: 'Proforma Invoice',
  CREDIT_INVOICE: 'Credit Invoice',
};

export const InvoiceWindowModal: React.FC<InvoiceWindowModalProps> = ({
  isOpen,
  onClose,
  invoiceToEdit,
  documentType = 'INVOICE',
  onSaved,
  onSavedAndPrint,
}) => {
  const activeDocType: DocumentType = invoiceToEdit?.documentType || documentType;
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '1000px',
          maxHeight: '92vh',
          background: 'var(--bg-card)',
          border: '1px solid var(--border-medium)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'modalSlideIn 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Modal Window Header */}
        <div
          style={{
            height: '32px',
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-medium)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 0.5rem 0 0.75rem',
            userSelect: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            <FileText size={14} color="#a81c1c" />
            <span>{DOC_TYPE_TITLES[activeDocType]}</span>
            {invoiceToEdit && (
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                (#{invoiceToEdit.invoiceNumber})
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center' }}>
            <button
              type="button"
              title="Minimize"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 24,
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                fontSize: '0.8rem',
              }}
            >
              —
            </button>
            <button
              type="button"
              title="Maximize"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 24,
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                fontSize: '0.85rem',
              }}
            >
              □
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 24,
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                fontSize: '0.85rem',
                transition: 'all 0.12s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = '#dc2626';
                e.currentTarget.style.color = '#ffffff';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
                e.currentTarget.style.color = 'var(--text-muted)';
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Modal Window Body */}
        <div style={{ padding: '0.55rem 0.75rem', overflowY: 'auto', flex: 1 }}>
          <InvoiceEditor
            mode="modal"
            invoiceToEdit={invoiceToEdit}
            documentType={activeDocType}
            onClose={onClose}
            onSaved={onSaved}
            onSavedAndPrint={onSavedAndPrint}
          />
        </div>
      </div>
    </div>
  );
};

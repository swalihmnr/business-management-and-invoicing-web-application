import React from 'react';
import { X, Keyboard, Info } from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  type?: 'shortcuts' | 'about';
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose, type = 'shortcuts' }) => {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '540px',
          background: 'var(--bg-surface)',
          borderRadius: 'var(--radius-lg, 8px)',
          border: '1px solid var(--border-medium)',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '0.85rem 1.25rem',
            background: 'var(--bg-card)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {type === 'shortcuts' ? <Keyboard size={18} color="var(--primary-500)" /> : <Info size={18} color="var(--primary-500)" />}
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>
              {type === 'shortcuts' ? 'Keyboard Shortcuts Reference' : 'About BizInvoice ERP'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '2px',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '1.25rem', overflowY: 'auto' }}>
          {type === 'shortcuts' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                Use these keyboard shortcuts for fast, seamless accounting and invoicing operations:
              </p>

              {[
                { key: 'F2', action: 'Create New Invoice' },
                { key: 'Ctrl + P', action: 'Print / Save Invoice as PDF' },
                { key: 'Esc', action: 'Close Modal or Current Window' },
                { key: 'Enter', action: 'Add Line Item in Invoice Editor' },
                { key: 'Tab', action: 'Move to Next Form Field' },
                { key: 'Ctrl + S', action: 'Save Invoice' },
              ].map((s) => (
                <div
                  key={s.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.45rem 0.65rem',
                    background: 'var(--bg-app)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.82rem',
                  }}
                >
                  <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{s.action}</span>
                  <kbd
                    style={{
                      background: 'var(--bg-card)',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-medium)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: 'var(--primary-500)',
                    }}
                  >
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '8px',
                    background: '#a81c1c',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: '1.25rem',
                  }}
                >
                  BI
                </div>
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>SIGNAL Invoicing ERP</h4>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Version 2.4.0 (Enterprise Commercial Edition)
                  </span>
                </div>
              </div>

              <div
                style={{
                  padding: '0.75rem 1rem',
                  borderRadius: '6px',
                  background: 'rgba(234, 179, 8, 0.12)',
                  border: '1px solid rgba(234, 179, 8, 0.4)',
                  fontSize: '0.78rem',
                  color: '#b45309',
                }}
              >
                <strong>License:</strong> Test / Trial Demonstration Version (Financial Year 2026-2027)
              </div>

              <p style={{ color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5, fontSize: '0.8rem' }}>
                Full-featured commercial invoicing, dispatch management, customer ledger, and tax reporting software built for small and medium businesses.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '0.65rem 1.25rem',
            background: 'var(--bg-card)',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '0.35rem 1rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--primary-500)',
              color: '#ffffff',
              border: 'none',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};


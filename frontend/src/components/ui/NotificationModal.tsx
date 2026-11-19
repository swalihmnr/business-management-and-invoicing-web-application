import React, { useEffect, useRef } from 'react';
import {
  CheckCircle2, AlertTriangle, XCircle, Info, Trash2, HelpCircle, X
} from 'lucide-react';
import { useNotificationStore } from '../../store/notification.store';

export const NotificationModal: React.FC = () => {
  const { isOpen, options, closeNotification } = useNotificationStore();
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'Escape') closeNotification();
      if (e.key === 'Enter' && confirmBtnRef.current) confirmBtnRef.current.click();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeNotification]);

  if (!isOpen || !options) return null;

  const type = options.type || 'info';

  const configs = {
    success: {
      accent: '#22c55e',
      accentDark: '#16a34a',
      glow: 'rgba(34, 197, 94, 0.25)',
      icon: <CheckCircle2 size={28} strokeWidth={2} />,
      label: 'Success',
    },
    warning: {
      accent: '#f59e0b',
      accentDark: '#d97706',
      glow: 'rgba(245, 158, 11, 0.25)',
      icon: <AlertTriangle size={28} strokeWidth={2} />,
      label: 'Warning',
    },
    error: {
      accent: '#ef4444',
      accentDark: '#dc2626',
      glow: 'rgba(239, 68, 68, 0.25)',
      icon: <XCircle size={28} strokeWidth={2} />,
      label: 'Error',
    },
    confirm: {
      accent: options.isDestructive ? '#ef4444' : '#6366f1',
      accentDark: options.isDestructive ? '#dc2626' : '#4f46e5',
      glow: options.isDestructive ? 'rgba(239,68,68,0.2)' : 'rgba(99,102,241,0.2)',
      icon: options.isDestructive
        ? <Trash2 size={28} strokeWidth={2} />
        : <HelpCircle size={28} strokeWidth={2} />,
      label: options.isDestructive ? 'Confirm Delete' : 'Confirm Action',
    },
    info: {
      accent: '#6366f1',
      accentDark: '#4f46e5',
      glow: 'rgba(99, 102, 241, 0.25)',
      icon: <Info size={28} strokeWidth={2} />,
      label: 'Information',
    },
  }[type];

  const handleConfirm = () => {
    if (options.onConfirm) options.onConfirm();
    useNotificationStore.setState({ isOpen: false, options: null });
  };

  const isConfirmType = type === 'confirm' || Boolean(options.cancelText);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        animation: 'notifFadeIn 0.18s ease-out forwards',
      }}
      onClick={closeNotification}
    >
      <style>{`
        @keyframes notifFadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes notifSlideUp {
          from { opacity: 0; transform: translateY(18px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        .notif-confirm-btn:hover { filter: brightness(1.12); transform: translateY(-1px); }
        .notif-cancel-btn:hover  { background: var(--bg-card-hover) !important; }
        .notif-close-btn:hover   { opacity: 1 !important; background: rgba(255,255,255,0.15) !important; }
      `}</style>

      <div
        style={{
          width: '100%',
          maxWidth: '440px',
          borderRadius: '16px',
          overflow: 'hidden',
          animation: 'notifSlideUp 0.22s cubic-bezier(0.34, 1.56, 0.64, 1) forwards',
          boxShadow: `0 0 0 1px rgba(255,255,255,0.08), 0 25px 50px rgba(0,0,0,0.5), 0 0 60px ${configs.glow}`,
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-medium)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Colored top accent bar ── */}
        <div style={{ height: '4px', background: `linear-gradient(90deg, ${configs.accent}, ${configs.accentDark})` }} />

        {/* ── Header ── */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '1rem 1.25rem 0',
          }}
        >
          <span
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: configs.accent,
            }}
          >
            {configs.label}
          </span>
          <button
            className="notif-close-btn"
            onClick={closeNotification}
            style={{
              width: 28, height: 28,
              borderRadius: '50%',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-muted)',
              opacity: 0.6,
              transition: 'all 0.15s ease',
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* ── Body ── */}
        <div style={{ padding: '0.85rem 1.25rem 1rem', display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
          {/* Icon bubble */}
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '14px',
              background: `linear-gradient(135deg, ${configs.accent}22, ${configs.accentDark}44)`,
              border: `1.5px solid ${configs.accent}55`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              color: configs.accent,
              boxShadow: `0 4px 12px ${configs.glow}`,
            }}
          >
            {configs.icon}
          </div>

          <div style={{ flex: 1, minWidth: 0, paddingTop: '2px' }}>
            <h4
              style={{
                margin: '0 0 0.3rem 0',
                fontSize: '1.05rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                lineHeight: 1.2,
              }}
            >
              {options.title}
            </h4>
            <p
              style={{
                margin: 0,
                fontSize: '0.85rem',
                lineHeight: 1.5,
                color: 'var(--text-secondary)',
              }}
            >
              {options.message}
            </p>

            {options.details && (
              <div
                style={{
                  marginTop: '0.75rem',
                  padding: '0.55rem 0.85rem',
                  borderRadius: '8px',
                  background: 'var(--bg-app)',
                  border: `1px solid ${configs.accent}33`,
                  fontSize: '0.78rem',
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--text-secondary)',
                  wordBreak: 'break-word',
                }}
              >
                {options.details}
              </div>
            )}
          </div>
        </div>

        {/* ── Footer Actions ── */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '0.6rem',
            padding: '0.85rem 1.25rem',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-app)',
          }}
        >
          {isConfirmType && (
            <button
              className="notif-cancel-btn"
              type="button"
              onClick={closeNotification}
              style={{
                padding: '0.5rem 1.15rem',
                borderRadius: '8px',
                fontSize: '0.83rem',
                fontWeight: 600,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                color: 'var(--text-primary)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {options.cancelText || 'Cancel'}
            </button>
          )}

          <button
            ref={confirmBtnRef}
            className="notif-confirm-btn"
            type="button"
            onClick={handleConfirm}
            style={{
              padding: '0.5rem 1.4rem',
              borderRadius: '8px',
              fontSize: '0.83rem',
              fontWeight: 700,
              background: `linear-gradient(135deg, ${configs.accent}, ${configs.accentDark})`,
              color: '#ffffff',
              border: 'none',
              cursor: 'pointer',
              boxShadow: `0 4px 12px ${configs.glow}`,
              transition: 'all 0.15s ease',
            }}
          >
            {options.confirmText || 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
};

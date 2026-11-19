import React from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';
import { useThemeStore } from '../../store/theme.store';
import { useNotificationStore } from '../../store/notification.store';
import {
  FileText, PlusCircle, Users, Package, Grid,
  ShoppingCart, Coins, BarChart2,
  Sun, Moon, LogOut
} from 'lucide-react';

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const { showConfirm } = useNotificationStore();
  const navigate = useNavigate();
  const location = useLocation();

  const ribbonItems = [
    {
      label: 'Sales',
      path: '/sales',
      Icon: FileText,
      color: '#f97316',
      bg: '#ffedd5',
      onClick: () => navigate('/sales'),
      active: location.pathname === '/sales' && !location.search.includes('new=true'),
    },
    {
      label: 'New Invoice',
      path: '/sales?new=true',
      Icon: PlusCircle,
      color: '#16a34a',
      bg: '#dcfce7',
      onClick: () => navigate('/sales?new=true'),
      active: location.search.includes('new=true') || location.pathname === '/invoices/new',
    },
    {
      label: 'Customers & Suppliers',
      path: '/customers/list',
      Icon: Users,
      color: '#15803d',
      bg: '#dcfce7',
      onClick: () => navigate('/customers/list'),
      active: location.pathname.startsWith('/customers'),
    },
    {
      label: 'Products & Services',
      path: '/products',
      Icon: Package,
      color: '#b45309',
      bg: '#fef3c7',
      onClick: () => navigate('/products'),
      active: location.pathname.startsWith('/products'),
    },
    {
      label: 'Categories',
      path: '/categories',
      Icon: Grid,
      color: '#ea580c',
      bg: '#ffedd5',
      onClick: () => navigate('/categories'),
      active: location.pathname === '/categories' || location.pathname === '/reports/categories',
    },
    {
      label: 'Purchases',
      path: '/inventory',
      Icon: ShoppingCart,
      color: '#4b5563',
      bg: '#f3f4f6',
      onClick: () => navigate('/inventory'),
      active: location.pathname.startsWith('/inventory'),
    },
    {
      label: 'Expenses',
      path: '/reports/profit',
      Icon: Coins,
      color: '#dc2626',
      bg: '#fee2e2',
      onClick: () => navigate('/reports/profit'),
      active: location.pathname === '/reports/profit',
    },
    {
      label: 'Reports',
      path: '/reports',
      Icon: BarChart2,
      color: '#2563eb',
      bg: '#dbeafe',
      onClick: () => navigate('/reports'),
      active: location.pathname === '/reports' || (location.pathname.startsWith('/reports') && location.pathname !== '/reports/categories' && location.pathname !== '/reports/profit'),
    },
  ];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        background: 'var(--bg-app)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* ── 1. Reference Crimson Title Bar ────────────────────────────── */}
      <div
        style={{
          height: '28px',
          background: '#a81c1c',
          color: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 0.85rem',
          fontSize: '0.75rem',
          fontWeight: 600,
          userSelect: 'none',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.2)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <FileText size={14} color="#ffffff" />
          <span style={{ fontWeight: 700, letterSpacing: '0.02em' }}>SIGNAL Advertising Experts</span>
          <span style={{ opacity: 0.75, fontSize: '0.7rem' }}>• Invoicing & Accounting</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.72rem' }}>
          <span style={{ opacity: 0.9 }}>Financial Year: <strong>2026-2027</strong></span>
          <span style={{ opacity: 0.4 }}>|</span>
          <span
            style={{
              background: 'rgba(234, 179, 8, 0.22)',
              border: '1px solid rgba(253, 224, 71, 0.55)',
              color: '#fef08a',
              padding: '2px 8px',
              borderRadius: '3px',
              fontSize: '0.7rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#facc15' }} />
            [Not Registered - Test / Trial Version]
          </span>
        </div>
      </div>

      {/* ── 2. Menu Bar ────────────────────────────────────────────── */}
      <div
        style={{
          height: '26px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          gap: '1.25rem',
          padding: '0 1.25rem',
          fontSize: '0.75rem',
          color: 'var(--text-secondary)',
          userSelect: 'none',
        }}
      >
        <span style={{ cursor: 'pointer' }} onClick={() => navigate('/sales')}>Program</span>
        <span style={{ cursor: 'pointer' }} onClick={() => navigate('/settings')}>Settings</span>
        <span style={{ cursor: 'pointer' }} onClick={() => navigate('/reports')}>Tools</span>
        <span style={{ cursor: 'pointer' }}>Help</span>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <button
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: '0.72rem',
              gap: '4px',
            }}
          >
            {theme === 'dark' ? <Sun size={13} color="#f59e0b" /> : <Moon size={13} color="var(--primary-500)" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {user?.name && (
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {user.name}
            </span>
          )}

          <button
            onClick={() => showConfirm({
              type: 'confirm',
              title: 'Sign Out',
              message: 'Are you sure you want to sign out of the application?',
              confirmText: 'Sign Out',
              cancelText: 'Cancel',
              onConfirm: () => logout(),
            })}
            title="Sign out"
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: '0.72rem',
              gap: '4px',
            }}
          >
            <LogOut size={12} />
            <span>Logout</span>
          </button>
        </div>
      </div>

      {/* ── 3. Reference Ribbon Toolbar ────────────────────────────── */}
      <header
        style={{
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-sm)',
          userSelect: 'none',
          padding: '0.35rem 0.85rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          overflowX: 'auto',
        }}
      >
        {/* Left vertical grip handle matching reference toolbar */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            padding: '0 4px',
            borderRight: '1px dotted var(--border-medium)',
            height: '42px',
            justifyContent: 'center',
            opacity: 0.6,
          }}
        >
          <div style={{ width: '2px', height: '2px', background: 'var(--text-muted)', borderRadius: '50%' }} />
          <div style={{ width: '2px', height: '2px', background: 'var(--text-muted)', borderRadius: '50%' }} />
          <div style={{ width: '2px', height: '2px', background: 'var(--text-muted)', borderRadius: '50%' }} />
        </div>

        {ribbonItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.2rem',
              padding: '0.35rem 0.65rem',
              minWidth: '70px',
              borderRadius: 'var(--radius-sm)',
              background: item.active
                ? 'color-mix(in srgb, var(--primary-500) 12%, var(--bg-card))'
                : 'transparent',
              border: item.active
                ? '1px solid var(--primary-500)'
                : '1px solid transparent',
              cursor: 'pointer',
              transition: 'all 0.12s ease',
              color: item.active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            onMouseEnter={(e) => {
              if (!item.active) {
                e.currentTarget.style.background = 'var(--bg-card-hover)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }
            }}
            onMouseLeave={(e) => {
              if (!item.active) {
                e.currentTarget.style.background = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '6px',
                background: item.active
                  ? item.color
                  : theme === 'dark'
                  ? `color-mix(in srgb, ${item.color} 25%, #1e293b)`
                  : item.bg,
                color: item.active ? '#ffffff' : item.color,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: item.active
                  ? `0 2px 6px color-mix(in srgb, ${item.color} 50%, transparent)`
                  : '0 1px 2px rgba(0,0,0,0.06)',
              }}
            >
              <item.Icon size={18} strokeWidth={2.2} />
            </div>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: item.active ? 700 : 500,
                whiteSpace: 'nowrap',
              }}
            >
              {item.label}
            </span>
          </button>
        ))}

        {/* Reference Quick Shortcut Lightning Icon */}
        <div style={{ marginLeft: 'auto', paddingRight: '0.5rem', color: 'var(--text-muted)', opacity: 0.7 }}>
          ⚡
        </div>
      </header>

      {/* ── Main Workspace Content Area ────────────────────────────── */}
      <main style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
        <div
          style={{
            maxWidth: '100%',
            padding: '0.4rem 0.85rem 1rem 0.85rem',
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <Outlet />
        </div>
      </main>
    </div>
  );
};

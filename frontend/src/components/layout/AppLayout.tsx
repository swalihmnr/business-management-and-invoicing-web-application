import React, { useState, useEffect, useRef } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';
import { useInvoiceStore } from '../../store/invoice.store';
import { useCustomerStore } from '../../store/customer.store';
import { useProductStore } from '../../store/product.store';
import { useCategoryStore } from '../../store/category.store';
import { useInvoiceSettingsStore } from '../../store/invoiceSettings.store';
import { useThemeStore } from '../../store/theme.store';
import { useNotificationStore } from '../../store/notification.store';
import { useLicenseStore } from '../../store/license.store';
import { useInvoiceThemeStore } from '../../store/invoiceTheme.store';
import {
  FileText, PlusCircle, Users, Package, Grid,
  ShoppingCart, Coins, BarChart2, ShieldCheck, HardDrive, CreditCard,
  Sun, Moon, LogOut, Palette, Printer, Keyboard, Info, ArrowRightLeft
} from 'lucide-react';
import { InvoiceThemeModal } from '../invoices/InvoiceThemeModal';
import { HelpModal } from './HelpModal';
import { isDesktop } from '../../utils/platform';

export const AppLayout: React.FC = () => {
  const { user, logout, hydrateMe, isAdmin } = useAuthStore();
  const fetchInvoices = useInvoiceStore((s) => s.fetchInvoices);
  const fetchAllPayments = useInvoiceStore((s) => s.fetchAllPayments);
  const fetchCustomers = useCustomerStore((s) => s.fetchCustomers);
  const fetchProducts = useProductStore((s) => s.fetchProducts);
  const fetchCategories = useCategoryStore((s) => s.fetchCategories);
  const fetchFieldSettings = useInvoiceSettingsStore((s) => s.fetchSettings);
  const { theme, toggleTheme } = useThemeStore();
  const { showConfirm } = useNotificationStore();
  const { status: licenseStatus, loadLicenseStatus } = useLicenseStore();
  const companyName = useInvoiceThemeStore((s) => s.themeConfig.companyName);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    hydrateMe();
    fetchInvoices();
    fetchAllPayments();
    fetchCustomers();
    fetchProducts();
    fetchCategories();
    fetchFieldSettings();
    loadLicenseStatus();
  }, [hydrateMe, fetchInvoices, fetchAllPayments, fetchCustomers, fetchProducts, fetchCategories, fetchFieldSettings, loadLicenseStatus]);

  const [activeMenu, setActiveMenu] = useState<'program' | 'settings' | 'tools' | 'help' | null>(null);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [helpModalType, setHelpModalType] = useState<'shortcuts' | 'about' | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
    {
      label: 'Import / Export',
      path: '/data-transfer',
      Icon: ArrowRightLeft,
      color: '#0d9488',
      bg: '#ccfbf1',
      onClick: () => navigate('/data-transfer'),
      active: location.pathname.startsWith('/data-transfer'),
    },
    ...(isAdmin() && !isDesktop()
      ? [
          {
            label: 'Admin Panel',
            path: '/admin',
            Icon: ShieldCheck,
            color: '#7c3aed',
            bg: '#ede9fe',
            onClick: () => navigate('/admin'),
            active: location.pathname.startsWith('/admin'),
          },
          {
            label: 'Remote Backup',
            path: '/backup',
            Icon: HardDrive,
            color: '#0891b2',
            bg: '#cffafe',
            onClick: () => navigate('/backup'),
            active: location.pathname.startsWith('/backup'),
          },
        ]
      : []),
    {
      label: 'Account & Plans',
      path: '/subscription',
      Icon: CreditCard,
      color: '#9333ea',
      bg: '#f3e8ff',
      onClick: () => navigate('/subscription'),
      active: location.pathname.startsWith('/subscription'),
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
        className="app-titlebar"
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
          <FileText size={14} color="#ffffff" />
          <span style={{ fontWeight: 700, letterSpacing: '0.02em', whiteSpace: 'nowrap' }}>{companyName || 'BizInvoice'}</span>
          <span className="app-titlebar-sub" style={{ opacity: 0.75, fontSize: '0.7rem', whiteSpace: 'nowrap' }}>• Invoicing & Accounting</span>
        </div>
        <div className="app-titlebar-right" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.72rem' }}>
          <span className="app-titlebar-fy" style={{ opacity: 0.9, whiteSpace: 'nowrap' }}>Financial Year: <strong>2026-2027</strong></span>
          <span className="app-titlebar-fy" style={{ opacity: 0.4 }}>|</span>
          <button
            type="button"
            onClick={() => navigate('/subscription')}
            className="app-titlebar-trial"
            style={{
              background:
                licenseStatus?.licenseStatus === 'active'
                  ? 'rgba(34, 197, 94, 0.22)'
                  : 'rgba(234, 179, 8, 0.22)',
              border:
                licenseStatus?.licenseStatus === 'active'
                  ? '1px solid rgba(134, 239, 172, 0.55)'
                  : '1px solid rgba(253, 224, 71, 0.55)',
              color: licenseStatus?.licenseStatus === 'active' ? '#dcfce7' : '#fef08a',
              padding: '2px 8px',
              borderRadius: '3px',
              fontSize: '0.7rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background: licenseStatus?.licenseStatus === 'active' ? '#4ade80' : '#facc15',
              }}
            />
            {licenseStatus?.licenseStatus === 'active'
              ? licenseStatus.subscriptionStatus === 'trialing'
                ? `Free Trial • ${licenseStatus.remainingDays}d left`
                : `${licenseStatus.plan?.name || 'Licensed'}`
              : licenseStatus?.licenseStatus === 'expired'
              ? 'Subscription Expired • Read-Only'
              : licenseStatus?.licenseStatus === 'offline_lease_expired'
              ? 'Offline Lease Expired • Sync Needed'
              : licenseStatus?.licenseStatus === 'revoked'
              ? 'License Revoked'
              : '[Activate Trial / License]'}
          </button>
        </div>
      </div>

      {/* ── 2. Menu Bar ────────────────────────────────────────────── */}
      <div
        ref={menuRef}
        className="app-menubar"
        style={{
          height: '26px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.25rem',
          padding: '0 0.85rem',
          fontSize: '0.75rem',
          color: 'var(--text-secondary)',
          userSelect: 'none',
          position: 'relative',
          zIndex: 900,
        }}
      >
        {/* 1. Program Menu */}
        <div style={{ position: 'relative' }}>
          <span
            onClick={() => setActiveMenu(activeMenu === 'program' ? null : 'program')}
            style={{
              padding: '2px 8px',
              borderRadius: '3px',
              cursor: 'pointer',
              fontWeight: 600,
              color: activeMenu === 'program' ? 'var(--text-primary)' : 'var(--text-secondary)',
              background: activeMenu === 'program' ? 'var(--bg-card-hover)' : 'transparent',
            }}
          >
            Program
          </span>
          {activeMenu === 'program' && (
            <div
              style={{
                position: 'absolute',
                top: '25px',
                left: 0,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                borderRadius: '4px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
                minWidth: '220px',
                padding: '4px',
                zIndex: 1000,
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              <button
                type="button"
                onClick={() => { navigate('/sales'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Sales & Invoices List</span>
                <kbd style={{ fontSize: '0.68rem', opacity: 0.6 }}>Ctrl+S</kbd>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/sales?new=true'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span style={{ fontWeight: 600, color: 'var(--success)' }}>+ New Invoice</span>
                <kbd style={{ fontSize: '0.68rem', opacity: 0.6 }}>F2</kbd>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/customers/list'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Customers & Suppliers</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/products'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Products & Price List</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/inventory'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Purchases & Inventory</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/payments'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Payment Receipts</span>
              </button>
              <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '3px 0' }} />
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  showConfirm({
                    type: 'confirm',
                    title: 'Sign Out',
                    message: 'Are you sure you want to exit the application?',
                    confirmText: 'Sign Out',
                    cancelText: 'Cancel',
                    onConfirm: () => logout(),
                  });
                }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Exit / Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {/* 2. Settings Menu */}
        <div style={{ position: 'relative' }}>
          <span
            onClick={() => setActiveMenu(activeMenu === 'settings' ? null : 'settings')}
            style={{
              padding: '2px 8px',
              borderRadius: '3px',
              cursor: 'pointer',
              fontWeight: 600,
              color: activeMenu === 'settings' ? 'var(--text-primary)' : 'var(--text-secondary)',
              background: activeMenu === 'settings' ? 'var(--bg-card-hover)' : 'transparent',
            }}
          >
            Settings
          </span>
          {activeMenu === 'settings' && (
            <div
              style={{
                position: 'absolute',
                top: '25px',
                left: 0,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                borderRadius: '4px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
                minWidth: '240px',
                padding: '4px',
                zIndex: 1000,
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              <button
                type="button"
                onClick={() => { setIsThemeModalOpen(true); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%', fontWeight: 600 }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <Palette size={14} color="var(--primary-500)" />
                <span>Customize Invoice Theme & Logo</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/settings'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Company & Tax Profile</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/subscription'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Account, Subscription &amp; Plans</span>
              </button>
              <button
                type="button"
                onClick={() => { toggleTheme(); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Toggle Dark / Light Mode</span>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{theme === 'dark' ? 'Dark' : 'Light'}</span>
              </button>
            </div>
          )}
        </div>

        {/* 3. Tools Menu */}
        <div style={{ position: 'relative' }}>
          <span
            onClick={() => setActiveMenu(activeMenu === 'tools' ? null : 'tools')}
            style={{
              padding: '2px 8px',
              borderRadius: '3px',
              cursor: 'pointer',
              fontWeight: 600,
              color: activeMenu === 'tools' ? 'var(--text-primary)' : 'var(--text-secondary)',
              background: activeMenu === 'tools' ? 'var(--bg-card-hover)' : 'transparent',
            }}
          >
            Tools
          </span>
          {activeMenu === 'tools' && (
            <div
              style={{
                position: 'absolute',
                top: '25px',
                left: 0,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                borderRadius: '4px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
                minWidth: '220px',
                padding: '4px',
                zIndex: 1000,
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              <button
                type="button"
                onClick={() => { window.print(); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Printer size={13} color="var(--primary-500)" />
                  Print Current View
                </span>
                <kbd style={{ fontSize: '0.68rem', opacity: 0.6 }}>Ctrl+P</kbd>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/reports/sales'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Sales & Tax Reports</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/reports/profit'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Profit & Loss Overview</span>
              </button>
              <button
                type="button"
                onClick={() => { navigate('/reports/inventory'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <span>Inventory & Stock Report</span>
              </button>
              <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '3px 0' }} />
              <button
                type="button"
                onClick={() => { navigate('/data-transfer'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <ArrowRightLeft size={13} color="var(--primary-500)" />
                <span>Import & Export Data (CSV / JSON)...</span>
              </button>
            </div>
          )}
        </div>

        {/* 4. Help Menu */}
        <div style={{ position: 'relative' }}>
          <span
            onClick={() => setActiveMenu(activeMenu === 'help' ? null : 'help')}
            style={{
              padding: '2px 8px',
              borderRadius: '3px',
              cursor: 'pointer',
              fontWeight: 600,
              color: activeMenu === 'help' ? 'var(--text-primary)' : 'var(--text-secondary)',
              background: activeMenu === 'help' ? 'var(--bg-card-hover)' : 'transparent',
            }}
          >
            Help
          </span>
          {activeMenu === 'help' && (
            <div
              style={{
                position: 'absolute',
                top: '25px',
                left: 0,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                borderRadius: '4px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
                minWidth: '220px',
                padding: '4px',
                zIndex: 1000,
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              <button
                type="button"
                onClick={() => { setHelpModalType('shortcuts'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <Keyboard size={13} color="var(--primary-500)" />
                <span>Keyboard Shortcuts Guide</span>
              </button>
              <button
                type="button"
                onClick={() => { setHelpModalType('about'); setActiveMenu(null); }}
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '6px 10px', borderRadius: '4px', fontSize: '0.78rem', color: 'var(--text-primary)', background: 'none', border: 'none', cursor: 'pointer', width: '100%' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-card-hover)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <Info size={13} color="var(--primary-500)" />
                <span>About & License Info</span>
              </button>
            </div>
          )}
        </div>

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
        {isDesktop() &&
          licenseStatus &&
          licenseStatus.licenseStatus !== 'active' &&
          licenseStatus.licenseStatus !== 'unlicensed' &&
          !location.pathname.startsWith('/subscription') && (
            <div
              style={{
                margin: '0.4rem 0.85rem 0',
                padding: '0.55rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(234, 179, 8, 0.12)',
                border: '1px solid rgba(234, 179, 8, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                fontSize: '0.8rem',
              }}
            >
              <span>
                {licenseStatus.error || 'Your subscription or offline lease needs attention.'}{' '}
                Existing invoices and backups remain accessible in read-only mode.
              </span>
              <button
                type="button"
                onClick={() => navigate('/subscription')}
                style={{
                  background: '#a81c1c',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '4px 10px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Manage Subscription
              </button>
            </div>
          )}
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

      {/* Invoice Theme & Logo Customizer Modal */}
      <InvoiceThemeModal
        isOpen={isThemeModalOpen}
        onClose={() => setIsThemeModalOpen(false)}
      />

      {/* Help & About Modal */}
      <HelpModal
        isOpen={!!helpModalType}
        type={helpModalType || 'shortcuts'}
        onClose={() => setHelpModalType(null)}
      />
    </div>
  );
};

import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { DateRangeFilter } from '../../components/reports/DateRangeFilter';
import type { ReportFilter } from '../../api/reports.api';
import '../../styles/reports.css';

export interface ReportsContextType {
  filter: ReportFilter;
  setFilter: React.Dispatch<React.SetStateAction<ReportFilter>>;
}

const navTabs = [
  { path: '/reports/sales', label: 'Sales' },
  { path: '/reports/profit', label: 'Profit & Margins' },
  { path: '/reports/products', label: 'Products' },
  { path: '/reports/categories', label: 'Categories' },
  { path: '/reports/customers', label: 'Customers' },
  { path: '/reports/receivables', label: 'Receivables' },
  { path: '/reports/payments', label: 'Payments' },
  { path: '/reports/inventory', label: 'Inventory' },
];

export const ReportsLayout: React.FC = () => {
  const [filter, setFilter] = useState<ReportFilter>({
    preset: 'this_month',
  });

  const location = useLocation();
  const hideDateFilter = location.pathname.includes('/inventory') || location.pathname.includes('/receivables');
  const currentTab = navTabs.find((t) => location.pathname === t.path) || navTabs[0];

  return (
    <div className="reports-container" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%' }}>
      {/* Top Header Row */}
      <div
        className="reports-header-row"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}
      >
        <h1
          className="reports-title"
          style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}
        >
          <span>Reports</span>
          <span style={{ fontSize: '0.85rem', fontWeight: 400, color: 'var(--text-muted)' }}>/</span>
          <span style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
            {currentTab.label}
          </span>
        </h1>

        {!hideDateFilter && (
          <DateRangeFilter filter={filter} onChange={setFilter} />
        )}
      </div>

      {/* Flat Tab Navigation */}
      <nav
        className="reports-flat-tabs"
        style={{
          display: 'flex',
          gap: '0.25rem',
          borderBottom: '1px solid var(--border-subtle)',
          overflowX: 'auto',
          paddingBottom: 0,
        }}
      >
        {navTabs.map((tab) => {
          const isActive = location.pathname === tab.path;
          return (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={`reports-flat-tab-item ${isActive ? 'active' : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 0.85rem',
                fontSize: '0.825rem',
                fontWeight: isActive ? 600 : 500,
                color: isActive ? 'var(--primary-500)' : 'var(--text-secondary)',
                textDecoration: 'none',
                whiteSpace: 'nowrap',
                borderBottom: isActive ? '2px solid var(--primary-500)' : '2px solid transparent',
                marginBottom: '-1px',
                transition: 'all 0.12s ease',
              }}
            >
              {tab.label}
            </NavLink>
          );
        })}
      </nav>

      {/* Report Content */}
      <Outlet context={{ filter, setFilter }} />
    </div>
  );
};

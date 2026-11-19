import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { ReportsContextType } from './ReportsLayout';
import { fetchCustomerReport, type CustomerReportItem } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';

export const CustomerReport: React.FC = () => {
  const { filter } = useOutletContext<ReportsContextType>();
  const [data, setData] = useState<CustomerReportItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchCustomerReport(filter)
      .then((res) => {
        if (mounted) setData(res);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [filter]);

  const formatCurrency = (val: number) => `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  const totalBilled = data.reduce((s, c) => s + c.totalPurchased, 0);
  const totalPaid = data.reduce((s, c) => s + c.totalPaid, 0);
  const totalDue = data.reduce((s, c) => s + c.amountDue, 0);
  const activeCustomers = data.length;

  const columns: Column<CustomerReportItem>[] = [
    {
      key: 'customerName',
      header: 'Customer',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600 }}>{row.customerName}</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{row.customerPhone}</div>
        </div>
      ),
    },
    {
      key: 'invoiceCount',
      header: 'Invoices',
      align: 'right',
      render: (row) => row.invoiceCount,
    },
    {
      key: 'totalPurchased',
      header: 'Billed',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--primary-500)' }}>
          {formatCurrency(row.totalPurchased)}
        </span>
      ),
    },
    {
      key: 'totalPaid',
      header: 'Paid',
      align: 'right',
      render: (row) => (
        <span style={{ color: 'var(--success)' }}>
          {formatCurrency(row.totalPaid)}
        </span>
      ),
    },
    {
      key: 'amountDue',
      header: 'Due',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: row.amountDue > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
          {formatCurrency(row.amountDue)}
        </span>
      ),
    },
    {
      key: 'avgOrderValue',
      header: 'Avg. Order',
      align: 'right',
      render: (row) => formatCurrency(row.avgOrderValue),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Stat Strip */}
      <div
        className="reports-stat-strip"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '1px',
          background: 'var(--border-subtle)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
        }}
      >
        <ReportKPICard
          title="Total Billed"
          value={formatCurrency(totalBilled)}
          subtitle="Cumulative turnover"
        />
        <ReportKPICard
          title="Active Accounts"
          value={activeCustomers}
          subtitle="Invoiced in period"
        />
        <ReportKPICard
          title="Collected"
          value={formatCurrency(totalPaid)}
          subtitle="Realized receipts"
        />
        <ReportKPICard
          title="Outstanding"
          value={formatCurrency(totalDue)}
          subtitle="Uncollected balance"
        />
      </div>

      {/* Table */}
      <ReportTable
        title="Customer Revenue Ledger"
        columns={columns}
        data={data}
        searchKey="customerName"
        searchPlaceholder="Filter customer or phone..."
        csvFilename="customer-revenue-report.csv"
        loading={loading}
      />
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import type { ReportsContextType } from './ReportsLayout';
import { fetchSalesReport, type SalesReportData } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';
import { Badge } from '../../components/ui/Badge';
import { useInvoiceStore } from '../../store/invoice.store';

export const SalesReport: React.FC = () => {
  const { filter } = useOutletContext<ReportsContextType>();
  const [data, setData] = useState<SalesReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const { invoices } = useInvoiceStore();

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchSalesReport(filter)
      .then((res) => {
        if (mounted) setData(res);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [filter, invoices]);

  const formatCurrency = (val: number) => `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  const columns: Column<any>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--primary-500)' }}>
          {row.invoiceNumber}
        </span>
      ),
    },
    { key: 'invoiceDate', header: 'Date' },
    { key: 'customerName', header: 'Customer' },
    {
      key: 'taxAmount',
      header: 'Tax (GST)',
      align: 'right',
      render: (row) => formatCurrency(row.taxAmount || 0),
    },
    {
      key: 'discountAmount',
      header: 'Discount',
      align: 'right',
      render: (row) => formatCurrency(row.discountAmount || 0),
    },
    {
      key: 'totalAmount',
      header: 'Total Amount',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600 }}>
          {formatCurrency(row.totalAmount || 0)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (row) => {
        if (row.status === 'PAID') return <Badge variant="success">Paid</Badge>;
        if (row.status === 'PARTIALLY_PAID') return <Badge variant="warning">Partial</Badge>;
        return <Badge variant="danger">Unpaid</Badge>;
      },
    },
  ];

  const hasTrend = Boolean(data?.dailyTrend && data.dailyTrend.length > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Unified Minimal Stat Strip */}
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
          title="Gross Sales"
          value={formatCurrency(data?.totalSales || 0)}
          subtitle="Total invoiced"
        />
        <ReportKPICard
          title="Invoices"
          value={data?.invoiceCount || 0}
          subtitle="Transactions"
        />
        <ReportKPICard
          title="Avg. Ticket"
          value={formatCurrency(data?.avgInvoiceValue || 0)}
          subtitle="Mean volume"
        />
        <ReportKPICard
          title="Collected"
          value={formatCurrency(data?.amountPaid || 0)}
          subtitle="Cash flow"
        />
        <ReportKPICard
          title="Outstanding"
          value={formatCurrency(data?.amountDue || 0)}
          subtitle="Uncollected"
        />
        <ReportKPICard
          title="Tax (GST)"
          value={formatCurrency(data?.totalTax || 0)}
          subtitle="Billed taxes"
        />
        <ReportKPICard
          title="Discounts"
          value={formatCurrency(data?.totalDiscount || 0)}
          subtitle="Concessions"
        />
      </div>

      {/* Daily Sales Trend (Rendered only when trend points exist) */}
      {hasTrend && (
        <div className="reports-trend-box">
          <div className="reports-trend-header">
            <span className="reports-trend-title">Daily Sales Trend</span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>Revenue over selected dates</span>
          </div>
          <div className="reports-trend-canvas">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data!.dailyTrend} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={10} tickLine={false} />
                <YAxis
                  stroke="var(--text-muted)"
                  fontSize={10}
                  tickLine={false}
                  tickFormatter={(val) => `₹${val}`}
                />
                <Tooltip
                  formatter={(val: any) => [`₹${Number(val).toLocaleString()}`, 'Revenue']}
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-medium)',
                    borderRadius: '6px',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    padding: '4px 8px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#6366f1"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#salesGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Invoices Breakdown Table */}
      <ReportTable
        title="Invoices Breakdown"
        columns={columns}
        data={invoices}
        searchKey="invoiceNumber"
        searchPlaceholder="Filter invoice # or customer..."
        csvFilename="sales-report.csv"
        loading={loading}
      />
    </div>
  );
};

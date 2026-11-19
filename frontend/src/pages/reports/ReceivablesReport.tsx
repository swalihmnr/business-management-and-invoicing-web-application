import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts';
import { fetchReceivablesReport, type ReceivablesReportData, type ReceivablesItem } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';
import { Badge } from '../../components/ui/Badge';
import { useInvoiceStore } from '../../store/invoice.store';

const BUCKET_COLORS: Record<string, string> = {
  '0-30': '#10b981',
  '31-60': '#f59e0b',
  '61-90': '#f97316',
  '90+': '#ef4444',
};

export const ReceivablesReport: React.FC = () => {
  const [data, setData] = useState<ReceivablesReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const { invoices } = useInvoiceStore();

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchReceivablesReport()
      .then((res) => {
        if (mounted) setData(res);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [invoices]);

  const formatCurrency = (val: number) => `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  const totalOutstanding = data?.rows.reduce((s, r) => s + r.amountDue, 0) || 0;
  const overdueCount = data?.rows.length || 0;

  const bucket30 = data?.buckets.find((b) => b.bucket === '0-30')?.totalDue || 0;
  const bucket60 = data?.buckets.find((b) => b.bucket === '31-60')?.totalDue || 0;
  const bucket90 = data?.buckets.find((b) => b.bucket === '61-90')?.totalDue || 0;
  const bucket90Plus = data?.buckets.find((b) => b.bucket === '90+')?.totalDue || 0;

  const columns: Column<ReceivablesItem>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--primary-500)' }}>
          {row.invoiceNumber}
        </span>
      ),
    },
    {
      key: 'customerName',
      header: 'Customer',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500 }}>{row.customerName}</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{row.customerPhone}</div>
        </div>
      ),
    },
    { key: 'invoiceDate', header: 'Date' },
    { key: 'dueDate', header: 'Due Date' },
    {
      key: 'totalAmount',
      header: 'Billed',
      align: 'right',
      render: (row) => formatCurrency(row.totalAmount),
    },
    {
      key: 'amountPaid',
      header: 'Paid',
      align: 'right',
      render: (row) => <span style={{ color: 'var(--success)' }}>{formatCurrency(row.amountPaid)}</span>,
    },
    {
      key: 'amountDue',
      header: 'Due',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--danger)' }}>
          {formatCurrency(row.amountDue)}
        </span>
      ),
    },
    {
      key: 'ageDays',
      header: 'Age',
      align: 'center',
      render: (row) => <span>{row.ageDays}d</span>,
    },
    {
      key: 'agingBucket',
      header: 'Bucket',
      align: 'center',
      render: (row) => {
        if (row.agingBucket === '0-30') return <Badge variant="success">0-30d</Badge>;
        if (row.agingBucket === '31-60') return <Badge variant="warning">31-60d</Badge>;
        if (row.agingBucket === '61-90') return <Badge variant="warning">61-90d</Badge>;
        return <Badge variant="danger">90d+</Badge>;
      },
    },
  ];

  const hasBuckets = Boolean(data?.buckets && data.buckets.some((b) => b.totalDue > 0));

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
          title="Total AR Due"
          value={formatCurrency(totalOutstanding)}
          subtitle={`${overdueCount} unpaid`}
        />
        <ReportKPICard
          title="0 - 30 Days"
          value={formatCurrency(bucket30)}
          subtitle="Current"
        />
        <ReportKPICard
          title="31 - 60 Days"
          value={formatCurrency(bucket60)}
          subtitle="Mild"
        />
        <ReportKPICard
          title="61 - 90 Days"
          value={formatCurrency(bucket90)}
          subtitle="Elevated"
        />
        <ReportKPICard
          title="90+ Days"
          value={formatCurrency(bucket90Plus)}
          subtitle="Critical"
        />
      </div>

      {/* Aging Schedule Chart (rendered only when dues exist) */}
      {hasBuckets && (
        <div className="reports-trend-box">
          <div className="reports-trend-header">
            <span className="reports-trend-title">AR Aging Distribution</span>
          </div>
          <div className="reports-trend-canvas">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data!.buckets} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
                <XAxis dataKey="bucket" stroke="var(--text-muted)" fontSize={10} tickFormatter={(v) => `${v}d`} />
                <YAxis
                  stroke="var(--text-muted)"
                  fontSize={10}
                  tickLine={false}
                  tickFormatter={(val) => `₹${val}`}
                />
                <Tooltip
                  formatter={(val: any) => [`₹${Number(val).toLocaleString()}`, 'Due']}
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-medium)',
                    borderRadius: '6px',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    padding: '4px 8px',
                  }}
                />
                <Bar dataKey="totalDue" radius={[2, 2, 0, 0]}>
                  {data!.buckets.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={BUCKET_COLORS[entry.bucket] || '#6366f1'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Table */}
      <ReportTable
        title="Pending Receivables Invoices"
        columns={columns}
        data={data?.rows || []}
        searchKey="invoiceNumber"
        searchPlaceholder="Filter invoice # or customer..."
        csvFilename="receivables-aging-report.csv"
        loading={loading}
      />
    </div>
  );
};

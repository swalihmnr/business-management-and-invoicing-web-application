import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { ReportsContextType } from './ReportsLayout';
import { fetchPaymentReport, type PaymentReportData } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';
import { Badge } from '../../components/ui/Badge';
import { useInvoiceStore } from '../../store/invoice.store';

export const PaymentReport: React.FC = () => {
  const { filter } = useOutletContext<ReportsContextType>();
  const [data, setData] = useState<PaymentReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const { getAllPayments } = useInvoiceStore();
  const allPayments = getAllPayments();

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchPaymentReport(filter)
      .then((res) => {
        if (mounted) setData(res);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [filter, allPayments.length]);

  const formatCurrency = (val: number) => `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  const totalCollected = data?.totalCollected || 0;
  const paymentCount = data?.paymentCount || 0;
  const topMethod = data?.byMethod[0];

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
    { key: 'customerName', header: 'Customer' },
    { key: 'paymentDate', header: 'Date' },
    {
      key: 'paymentMethod',
      header: 'Method',
      render: (row) => <Badge variant="neutral">{row.paymentMethod}</Badge>,
    },
    {
      key: 'referenceNumber',
      header: 'Ref #',
      render: (row) => row.referenceNumber || '—',
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--success)' }}>
          {formatCurrency(row.amount)}
        </span>
      ),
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
          title="Cash Collected"
          value={formatCurrency(totalCollected)}
          subtitle="Realized revenue"
        />
        <ReportKPICard
          title="Receipts"
          value={paymentCount}
          subtitle="Cleared"
        />
        <ReportKPICard
          title="Primary Channel"
          value={topMethod ? topMethod.method : 'None'}
          subtitle={topMethod ? `${formatCurrency(topMethod.amount)} (${topMethod.percentage.toFixed(0)}%)` : 'No data'}
        />
        <ReportKPICard
          title="Avg. Size"
          value={formatCurrency(paymentCount > 0 ? totalCollected / paymentCount : 0)}
          subtitle="Per payment"
        />
      </div>

      {/* Table */}
      <ReportTable
        title="Payment Receipts Ledger"
        columns={columns}
        data={allPayments}
        searchKey="invoiceNumber"
        searchPlaceholder="Filter invoice #, customer or reference..."
        csvFilename="payment-collections-report.csv"
        loading={loading}
      />
    </div>
  );
};

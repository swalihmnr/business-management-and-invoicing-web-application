import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import type { ReportsContextType } from './ReportsLayout';
import { fetchProductReport, type ProductReportItem } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';
import { Badge } from '../../components/ui/Badge';

export const ProductsReport: React.FC = () => {
  const { filter } = useOutletContext<ReportsContextType>();
  const [data, setData] = useState<ProductReportItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchProductReport(filter)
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

  const totalRevenue = data.reduce((s, i) => s + i.revenue, 0);
  const totalUnits = data.reduce((s, i) => s + i.unitsSold, 0);
  const totalProfit = data.reduce((s, i) => s + i.profit, 0);
  const topProduct = data[0];

  const topProductsChart = data.slice(0, 6).map((p) => ({
    name: p.name.length > 12 ? p.name.slice(0, 10) + '…' : p.name,
    revenue: p.revenue,
  }));

  const columns: Column<ProductReportItem>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600 }}>{row.name}</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{row.sku}</div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => <Badge variant="neutral">{row.category || 'General'}</Badge>,
    },
    {
      key: 'unitsSold',
      header: 'Units',
      align: 'right',
      render: (row) => row.unitsSold,
    },
    {
      key: 'revenue',
      header: 'Revenue',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--primary-500)' }}>
          {formatCurrency(row.revenue)}
        </span>
      ),
    },
    {
      key: 'cost',
      header: 'Cost',
      align: 'right',
      render: (row) => formatCurrency(row.cost),
    },
    {
      key: 'profit',
      header: 'Profit',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: row.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
          {formatCurrency(row.profit)}
        </span>
      ),
    },
    {
      key: 'invoiceCount',
      header: 'Invoices',
      align: 'right',
      render: (row) => row.invoiceCount,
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
          title="Revenue"
          value={formatCurrency(totalRevenue)}
          subtitle="Catalog sales"
        />
        <ReportKPICard
          title="Units Sold"
          value={totalUnits}
          subtitle="Dispatched"
        />
        <ReportKPICard
          title="Gross Profit"
          value={formatCurrency(totalProfit)}
          subtitle="Margin"
        />
        <ReportKPICard
          title="Top Product"
          value={topProduct ? (topProduct.name.length > 12 ? topProduct.name.slice(0, 10) + '…' : topProduct.name) : 'None'}
          subtitle={topProduct ? formatCurrency(topProduct.revenue) : 'No sales'}
        />
      </div>

      {/* Top Products Trend */}
      {topProductsChart.length > 0 && (
        <div className="reports-trend-box">
          <div className="reports-trend-header">
            <span className="reports-trend-title">Top Products by Revenue</span>
          </div>
          <div className="reports-trend-canvas">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topProductsChart} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
                <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={10} interval={0} />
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
                <Bar dataKey="revenue" fill="#6366f1" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Table */}
      <ReportTable
        title="Product Performance Ledger"
        columns={columns}
        data={data}
        searchKey="name"
        searchPlaceholder="Filter product or SKU..."
        csvFilename="product-sales-report.csv"
        loading={loading}
      />
    </div>
  );
};

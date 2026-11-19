import React, { useEffect, useState } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { ReportsContextType } from './ReportsLayout';
import { fetchCategoryReport, type CategoryReportItem } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';

export const CategoriesReport: React.FC = () => {
  const navigate = useNavigate();
  const { filter } = useOutletContext<ReportsContextType>();
  const [data, setData] = useState<CategoryReportItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchCategoryReport(filter)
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
  const topCategory = data[0];

  const columns: Column<CategoryReportItem>[] = [
    {
      key: 'category',
      header: 'Category',
      render: (row) => (
        <span style={{ fontWeight: 600 }}>
          {row.category}
        </span>
      ),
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
      key: 'percentageOfTotal',
      header: 'Share',
      align: 'right',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.4rem' }}>
          <div
            style={{
              width: '40px',
              height: '3px',
              backgroundColor: 'var(--border-subtle)',
              borderRadius: '99px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${row.percentageOfTotal}%`,
                height: '100%',
                backgroundColor: 'var(--primary-500)',
                borderRadius: '99px',
              }}
            />
          </div>
          <span style={{ fontWeight: 600, fontSize: '0.75rem' }}>{row.percentageOfTotal.toFixed(1)}%</span>
        </div>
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
          title="Total Revenue"
          value={formatCurrency(totalRevenue)}
          subtitle="All categories"
        />
        <ReportKPICard
          title="Active Categories"
          value={data.length}
          subtitle="With sales"
        />
        <ReportKPICard
          title="Units Sold"
          value={totalUnits}
          subtitle="Dispatched"
        />
        <ReportKPICard
          title="Top Category"
          value={topCategory ? topCategory.category : 'None'}
          subtitle={topCategory ? `${topCategory.percentageOfTotal.toFixed(1)}% share` : 'No sales'}
        />
      </div>

      {/* Table */}
      <ReportTable
        title="Category Revenue Distribution"
        subtitle="Classification breakdown"
        columns={columns}
        data={data}
        searchKey="category"
        searchPlaceholder="Filter category..."
        csvFilename="category-sales-report.csv"
        loading={loading}
      />

      <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => navigate('/categories')}
          style={{ fontSize: '0.775rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
        >
          <Plus size={13} />
          Manage Categories
        </Button>
      </div>
    </div>
  );
};

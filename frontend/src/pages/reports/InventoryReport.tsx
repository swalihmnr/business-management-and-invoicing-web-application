import React, { useEffect, useState } from 'react';
import { fetchInventoryReport, type InventoryReportData, type InventoryReportItem } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';
import { Badge } from '../../components/ui/Badge';
import { useProductStore } from '../../store/product.store';

export const InventoryReport: React.FC = () => {
  const [data, setData] = useState<InventoryReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const { products } = useProductStore();

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchInventoryReport()
      .then((res) => {
        if (mounted) setData(res);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [products]);

  const formatCurrency = (val: number) => `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  const columns: Column<InventoryReportItem>[] = [
    {
      key: 'name',
      header: 'Product / SKU',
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
      key: 'stock',
      header: 'Stock',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: row.stock === 0 ? 'var(--danger)' : 'var(--text-primary)' }}>
          {row.stock}
        </span>
      ),
    },
    {
      key: 'purchasePrice',
      header: 'Unit Cost',
      align: 'right',
      render: (row) => formatCurrency(row.purchasePrice),
    },
    {
      key: 'sellingPrice',
      header: 'Unit Retail',
      align: 'right',
      render: (row) => formatCurrency(row.sellingPrice),
    },
    {
      key: 'stockValueCost',
      header: 'Cost Valuation',
      align: 'right',
      render: (row) => (
        <span style={{ color: 'var(--text-secondary)' }}>
          {formatCurrency(row.stockValueCost)}
        </span>
      ),
    },
    {
      key: 'stockValueRetail',
      header: 'Retail Valuation',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: 'var(--primary-500)' }}>
          {formatCurrency(row.stockValueRetail)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (row) => {
        if (row.status === 'Out of Stock') return <Badge variant="danger">Out of Stock</Badge>;
        if (row.status === 'Low Stock') return <Badge variant="warning">Low Stock</Badge>;
        return <Badge variant="success">In Stock</Badge>;
      },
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
          title="Cost Valuation"
          value={formatCurrency(data?.totalCostValue || 0)}
          subtitle="Tied capital"
        />
        <ReportKPICard
          title="Retail Valuation"
          value={formatCurrency(data?.totalRetailValue || 0)}
          subtitle="Potential sales"
        />
        <ReportKPICard
          title="Unrealized Profit"
          value={formatCurrency(data?.potentialProfit || 0)}
          subtitle="Projected margin"
        />
        <ReportKPICard
          title="Units In Stock"
          value={data?.totalUnits || 0}
          subtitle={`${data?.totalSkus || 0} SKUs`}
        />
        <ReportKPICard
          title="Low Stock Risk"
          value={`${(data?.lowStockCount || 0) + (data?.outOfStockCount || 0)}`}
          subtitle={`${data?.outOfStockCount || 0} zero stock`}
        />
      </div>

      {/* Table */}
      <ReportTable
        title="Inventory Valuation & Stock Health Ledger"
        columns={columns}
        data={data?.items || []}
        searchKey="name"
        searchPlaceholder="Filter product or SKU..."
        csvFilename="inventory-valuation-report.csv"
        loading={loading}
      />
    </div>
  );
};

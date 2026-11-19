import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import type { ReportsContextType } from './ReportsLayout';
import { fetchProfitReport, type ProfitReportData } from '../../api/reports.api';
import { ReportKPICard } from '../../components/reports/ReportKPICard';
import { ReportTable, type Column } from '../../components/reports/ReportTable';

export const ProfitReport: React.FC = () => {
  const { filter } = useOutletContext<ReportsContextType>();
  const [data, setData] = useState<ProfitReportData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchProfitReport(filter)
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

  const columns: Column<any>[] = [
    { key: 'date', header: 'Date' },
    {
      key: 'revenue',
      header: 'Revenue',
      align: 'right',
      render: (row) => formatCurrency(row.revenue || 0),
    },
    {
      key: 'cogs',
      header: 'COGS',
      align: 'right',
      render: (row) => (
        <span style={{ color: 'var(--danger)' }}>
          {formatCurrency(row.cogs || 0)}
        </span>
      ),
    },
    {
      key: 'grossProfit',
      header: 'Profit',
      align: 'right',
      render: (row) => (
        <span style={{ fontWeight: 600, color: (row.grossProfit || 0) >= 0 ? 'var(--success)' : 'var(--danger)' }}>
          {formatCurrency(row.grossProfit || 0)}
        </span>
      ),
    },
    {
      key: 'margin',
      header: 'Margin %',
      align: 'right',
      render: (row) => {
        const pct = row.revenue > 0 ? ((row.grossProfit / row.revenue) * 100).toFixed(1) : '0.0';
        return <span style={{ fontWeight: 600 }}>{pct}%</span>;
      },
    },
  ];

  const hasTrend = Boolean(data?.byDate && data.byDate.length > 0);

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
          value={formatCurrency(data?.revenue || 0)}
          subtitle="Turnover"
        />
        <ReportKPICard
          title="COGS"
          value={formatCurrency(data?.cogs || 0)}
          subtitle="Acquisition"
        />
        <ReportKPICard
          title="Gross Profit"
          value={formatCurrency(data?.grossProfit || 0)}
          subtitle="Net margin"
        />
        <ReportKPICard
          title="Margin %"
          value={`${(data?.grossMarginPct || 0).toFixed(1)}%`}
          subtitle="Profitability"
        />
      </div>

      {/* Comparison Chart */}
      {hasTrend && (
        <div className="reports-trend-box">
          <div className="reports-trend-header">
            <span className="reports-trend-title">Profit & Cost Distribution</span>
          </div>
          <div className="reports-trend-canvas">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data!.byDate} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
                <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={10} tickLine={false} />
                <YAxis
                  stroke="var(--text-muted)"
                  fontSize={10}
                  tickLine={false}
                  tickFormatter={(val) => `₹${val}`}
                />
                <Tooltip
                  formatter={(val: any, name: any) => [`₹${Number(val).toLocaleString()}`, name]}
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-medium)',
                    borderRadius: '6px',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    padding: '4px 8px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '0.7rem' }} />
                <Bar dataKey="revenue" name="Revenue" fill="#6366f1" radius={[2, 2, 0, 0]} />
                <Bar dataKey="cogs" name="COGS" fill="#ef4444" radius={[2, 2, 0, 0]} />
                <Bar dataKey="grossProfit" name="Profit" fill="#10b981" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Table */}
      <ReportTable
        title="Daily Profitability Breakdown"
        columns={columns}
        data={data?.byDate || []}
        searchKey="date"
        searchPlaceholder="Filter date..."
        csvFilename="profit-margin-report.csv"
        loading={loading}
      />
    </div>
  );
};

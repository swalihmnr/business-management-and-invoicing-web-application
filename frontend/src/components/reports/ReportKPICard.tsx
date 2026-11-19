import React from 'react';

export interface ReportKPICardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ElementType;
  variant?: 'primary' | 'success' | 'warning' | 'danger' | 'purple' | 'cyan';
  trend?: {
    value: string;
    isPositive?: boolean;
    label?: string;
  };
}

export const ReportKPICard: React.FC<ReportKPICardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  trend,
}) => {
  return (
    <div
      className="reports-stat-cell"
      style={{
        background: 'var(--bg-card)',
        padding: '0.75rem 1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.2rem',
        boxSizing: 'border-box',
      }}
    >
      <div
        className="reports-stat-label"
        style={{
          fontSize: '0.7rem',
          fontWeight: 600,
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
        }}
      >
        {Icon && <Icon size={12} style={{ opacity: 0.7 }} />}
        <span>{title}</span>
      </div>

      <div
        className="reports-stat-val"
        style={{
          fontSize: '1.35rem',
          fontWeight: 700,
          letterSpacing: '-0.02em',
          color: 'var(--text-primary)',
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1.2,
        }}
      >
        {value}
      </div>

      {(subtitle || trend) && (
        <div
          className="reports-stat-sub"
          style={{
            fontSize: '0.725rem',
            color: 'var(--text-secondary)',
          }}
        >
          {trend && (
            <span
              style={{
                fontWeight: 600,
                color: trend.isPositive ? 'var(--success)' : 'var(--danger)',
                marginRight: '0.35rem',
              }}
            >
              {trend.value}
            </span>
          )}
          {subtitle && <span>{subtitle}</span>}
        </div>
      )}
    </div>
  );
};

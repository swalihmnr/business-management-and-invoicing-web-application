import React from 'react';
import { Calendar, RotateCcw } from 'lucide-react';
import type { DatePreset, ReportFilter } from '../../api/reports.api';

interface DateRangeFilterProps {
  filter: ReportFilter;
  onChange: (filter: ReportFilter) => void;
  hideDates?: boolean;
}

const presets: Array<{ id: DatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' },
];

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  filter,
  onChange,
  hideDates = false,
}) => {
  const currentPreset = filter.preset || (filter.startDate ? 'custom' : 'this_month');

  const handlePresetClick = (preset: DatePreset) => {
    if (preset === 'custom') {
      onChange({
        ...filter,
        preset: 'custom',
        startDate: filter.startDate || new Date().toISOString().slice(0, 10),
        endDate: filter.endDate || new Date().toISOString().slice(0, 10),
      });
    } else {
      onChange({
        preset,
        startDate: undefined,
        endDate: undefined,
      });
    }
  };

  const handleReset = () => {
    onChange({ preset: 'this_month' });
  };

  if (hideDates) return null;

  return (
    <div
      className="reports-date-filter-wrap"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.25rem',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-sm)',
        padding: '0.2rem 0.35rem',
      }}
    >
      <Calendar size={12} style={{ color: 'var(--text-muted)', marginLeft: '0.2rem' }} />

      {presets.map((p) => {
        const isActive = currentPreset === p.id;
        return (
          <button
            key={p.id}
            onClick={() => handlePresetClick(p.id)}
            type="button"
            className={`reports-date-btn ${isActive ? 'active' : ''}`}
            style={{
              padding: '0.25rem 0.5rem',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: isActive ? 600 : 500,
              color: isActive ? 'var(--primary-500)' : 'var(--text-secondary)',
              background: isActive ? 'var(--bg-card)' : 'transparent',
              border: 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              boxShadow: isActive ? '0 1px 2px rgba(0, 0, 0, 0.08)' : 'none',
            }}
          >
            {p.label}
          </button>
        );
      })}

      {currentPreset === 'custom' && (
        <div className="reports-date-inputs" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0 0.2rem' }}>
          <input
            type="date"
            value={filter.startDate || ''}
            onChange={(e) => onChange({ ...filter, preset: 'custom', startDate: e.target.value })}
            className="reports-date-input"
            style={{
              fontSize: '0.725rem',
              padding: '0.2rem 0.35rem',
              borderRadius: '4px',
              border: '1px solid var(--border-medium)',
              background: 'var(--bg-card)',
              color: 'var(--text-primary)',
            }}
          />
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>–</span>
          <input
            type="date"
            value={filter.endDate || ''}
            onChange={(e) => onChange({ ...filter, preset: 'custom', endDate: e.target.value })}
            className="reports-date-input"
            style={{
              fontSize: '0.725rem',
              padding: '0.2rem 0.35rem',
              borderRadius: '4px',
              border: '1px solid var(--border-medium)',
              background: 'var(--bg-card)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      )}

      {currentPreset !== 'this_month' && (
        <button
          onClick={handleReset}
          type="button"
          title="Reset filter"
          className="reports-date-btn"
          style={{
            color: 'var(--text-muted)',
            padding: '0.2rem 0.35rem',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          <RotateCcw size={11} />
        </button>
      )}
    </div>
  );
};

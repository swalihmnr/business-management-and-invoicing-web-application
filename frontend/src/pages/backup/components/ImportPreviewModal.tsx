import React, { useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { CheckCircle2, AlertTriangle, ShieldAlert, Database, Upload } from 'lucide-react';
import type { BackupManifest } from '../../../store/backup.store';

interface ImportPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  preview: {
    manifest: BackupManifest;
    actualChecksum: string;
    schemaCompatible: boolean;
    currentSchemaVersion: string;
  } | null;
  onConfirmImport: () => Promise<void>;
  importing: boolean;
}

export const ImportPreviewModal: React.FC<ImportPreviewModalProps> = ({
  isOpen,
  onClose,
  preview,
  onConfirmImport,
  importing,
}) => {
  const [confirmed, setConfirmed] = useState(false);

  if (!preview) return null;
  const { manifest, actualChecksum, schemaCompatible, currentSchemaVersion } = preview;

  const checksumValid = !manifest.checksumSha256 || manifest.checksumSha256 === actualChecksum;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Backup Import Preview" maxWidth="580px">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Verification status */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: checksumValid && schemaCompatible ? 'rgba(22, 163, 74, 0.08)' : 'rgba(220, 38, 38, 0.08)',
            border: `1px solid ${checksumValid && schemaCompatible ? 'rgba(22, 163, 74, 0.3)' : 'rgba(220, 38, 38, 0.3)'}`,
          }}
        >
          {checksumValid && schemaCompatible ? (
            <CheckCircle2 size={20} color="#16a34a" />
          ) : (
            <AlertTriangle size={20} color="#dc2626" />
          )}
          <div style={{ fontSize: '0.83rem' }}>
            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
              {checksumValid ? 'Integrity & Decryption Verified' : 'Checksum Mismatch'}
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
              Schema v{manifest.schemaVersion} (Current: v{currentSchemaVersion}) · SHA-256: {actualChecksum.slice(0, 16)}…
            </div>
          </div>
        </div>

        {/* Source metadata */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.65rem',
            padding: '0.85rem 1rem',
            background: 'var(--bg-app)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
            fontSize: '0.8rem',
          }}
        >
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Backup ID: </span>
            <strong style={{ fontFamily: 'monospace' }}>{manifest.backupId}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Source Host: </span>
            <strong>{manifest.hostname}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Created: </span>
            <strong>{new Date(manifest.createdAt).toLocaleString()}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Database: </span>
            <strong>{manifest.databaseName}</strong>
          </div>
        </div>

        {/* Table counts */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.5rem' }}>
            <Database size={14} color="var(--primary-500)" />
            Records Included in Snapshot
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '0.5rem',
            }}
          >
            {Object.entries(manifest.tableCounts || {}).map(([table, count]) => (
              <div
                key={table}
                style={{
                  padding: '0.55rem 0.75rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.78rem',
                }}
              >
                <span style={{ color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                  {table.replace(/_/g, ' ')}
                </span>
                <Badge variant="info">{count}</Badge>
              </div>
            ))}
          </div>
        </div>

        {/* Safety notice & confirmation */}
        <div
          style={{
            padding: '0.85rem 1rem',
            background: 'rgba(217, 119, 6, 0.08)',
            border: '1px solid rgba(217, 119, 6, 0.3)',
            borderRadius: 'var(--radius-md)',
            fontSize: '0.8rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: '#d97706' }}>
            <ShieldAlert size={16} />
            Safe Restoration Guarantee
          </div>
          <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            Before restoring, the local agent will automatically create a <strong>pre-import safety backup</strong> of your current database.
            Restoring will replace the local database contents with this snapshot.
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I have verified the preview and want to restore this backup
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
          <Button type="button" variant="secondary" onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            icon={<Upload size={14} />}
            isLoading={importing}
            disabled={!confirmed || !checksumValid}
            onClick={onConfirmImport}
          >
            Confirm & Restore
          </Button>
        </div>
      </div>
    </Modal>
  );
};


import React, { useState, useEffect, useCallback } from 'react';
import {
  HardDrive,
  RefreshCw,
  Download,
  Upload,
  Cloud,
  Server,
  KeyRound,
  CheckCircle2,
  XCircle,
  Copy,
  Trash2,
  Plus,
  Terminal,
  ShieldCheck,
  Clock,
  Wifi,
  WifiOff,
  FileArchive,
  Play,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import {
  useBackupStore,
  buildAgentAuthHeaders,
  type BackupManifest,
  type RemotePeer,
} from '../../store/backup.store';
import { ImportPreviewModal } from './components/ImportPreviewModal';

type TabId = 'device' | 'remote' | 'history' | 'gdrive';

interface LocalAgentStatus {
  online: boolean;
  agentVersion: string;
  hostname: string;
  platform: string;
  uptime: number;
  uptimeHuman: string;
  registeredDevices: number;
  lastBackup: { backupId: string; createdAt: string; status: string } | null;
}

interface RegisteredDevice {
  deviceId: string;
  deviceName: string;
  registeredAt: string;
  lastSeenAt: string | null;
  ipAddress: string | null;
}

interface AgentLogEntry {
  time?: number;
  level?: number;
  msg?: string;
  backupId?: string;
}

interface GDriveStatus {
  configured: boolean;
  connected: boolean;
  scope: string | null;
}

interface GDriveFile {
  id: string;
  name: string;
  size: string;
  createdTime: string;
  description?: string;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const BackupPage: React.FC = () => {
  const { localAgentUrl, setLocalAgentUrl, peers, addPeer, removePeer, updatePeerStatus } = useBackupStore();

  const [tab, setTab] = useState<TabId>('device');
  const [loading, setLoading] = useState(false);

  // Local agent state
  const [localStatus, setLocalStatus] = useState<LocalAgentStatus | null>(null);
  const [registeredDevices, setRegisteredDevices] = useState<RegisteredDevice[]>([]);
  const [localHistory, setLocalHistory] = useState<BackupManifest[]>([]);
  const [logs, setLogs] = useState<AgentLogEntry[]>([]);
  const [pairingCode, setPairingCode] = useState<{ code: string; secondsRemaining: number } | null>(null);
  const [creatingLocalBackup, setCreatingLocalBackup] = useState(false);

  // Pair new remote computer modal
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairUrl, setPairUrl] = useState('http://100.');
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairLabel, setPairLabel] = useState('');
  const [pairing, setPairing] = useState(false);

  // Remote backup job tracking
  const [remoteJob, setRemoteJob] = useState<{
    peerId: string;
    backupId: string;
    status: string;
    progress: number;
    step: string;
    error?: string;
    checksumSha256?: string;
  } | null>(null);

  // Downloaded/uploaded encrypted file awaiting preview/import
  const [pendingImport, setPendingImport] = useState<{
    fileBase64: string;
    sharedKey: string;
    expectedChecksum?: string;
  } | null>(null);
  const [previewData, setPreviewData] = useState<{
    manifest: BackupManifest;
    actualChecksum: string;
    schemaCompatible: boolean;
    currentSchemaVersion: string;
  } | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  // Manual file import modal
  const [manualImportOpen, setManualImportOpen] = useState(false);
  const [manualKey, setManualKey] = useState('');
  const [manualFile, setManualFile] = useState<File | null>(null);

  // Google Drive state
  const [gdriveStatus, setGdriveStatus] = useState<GDriveStatus | null>(null);
  const [gdriveFiles, setGdriveFiles] = useState<GDriveFile[]>([]);
  const [gdriveCode, setGdriveCode] = useState('');
  const [uploadingDriveId, setUploadingDriveId] = useState<string | null>(null);

  const loadLocalAgent = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, devRes, histRes, logsRes, pairRes, gdRes] = await Promise.all([
        fetch(`${localAgentUrl}/agent/status`),
        fetch(`${localAgentUrl}/agent/status/devices`),
        fetch(`${localAgentUrl}/agent/local/history`),
        fetch(`${localAgentUrl}/agent/status/logs?limit=40`),
        fetch(`${localAgentUrl}/agent/status/pairing`),
        fetch(`${localAgentUrl}/agent/gdrive/status`),
      ]);

      if (statusRes.ok) {
        const s = await statusRes.json();
        setLocalStatus(s.data);
      } else {
        setLocalStatus(null);
      }
      if (devRes.ok) setRegisteredDevices((await devRes.json()).data || []);
      if (histRes.ok) setLocalHistory((await histRes.json()).data || []);
      if (logsRes.ok) setLogs((await logsRes.json()).data || []);
      if (pairRes.ok) {
        const p = (await pairRes.json()).data;
        setPairingCode(p.active ? { code: p.code, secondsRemaining: p.secondsRemaining } : null);
      }
      if (gdRes.ok) {
        const gd = (await gdRes.json()).data as GDriveStatus;
        setGdriveStatus(gd);
        if (gd.connected) {
          const filesRes = await fetch(`${localAgentUrl}/agent/gdrive/files`);
          if (filesRes.ok) setGdriveFiles((await filesRes.json()).data || []);
        }
      }
    } catch {
      setLocalStatus(null);
    } finally {
      setLoading(false);
    }
  }, [localAgentUrl]);

  const checkAllPeers = useCallback(async () => {
    await Promise.all(
      peers.map(async (peer) => {
        try {
          const res = await fetch(`${peer.agentUrl}/agent/status`, { signal: AbortSignal.timeout(4000) });
          if (res.ok) {
            const json = await res.json();
            updatePeerStatus(peer.id, {
              online: true,
              hostname: json.data.hostname,
              agentVersion: json.data.agentVersion,
              uptimeHuman: json.data.uptimeHuman,
              lastBackupAt: json.data.lastBackup?.createdAt ?? null,
              checkedAt: new Date().toISOString(),
            });
          } else {
            updatePeerStatus(peer.id, { online: false, checkedAt: new Date().toISOString() });
          }
        } catch {
          updatePeerStatus(peer.id, { online: false, checkedAt: new Date().toISOString() });
        }
      })
    );
  }, [peers, updatePeerStatus]);

  useEffect(() => {
    loadLocalAgent();
  }, [loadLocalAgent]);

  useEffect(() => {
    if (tab === 'remote' && peers.length > 0) {
      checkAllPeers();
    }
  }, [tab, peers.length, checkAllPeers]);

  /* ── Local actions ── */
  const handleGeneratePairing = async () => {
    try {
      const res = await fetch(`${localAgentUrl}/agent/status/pairing/generate`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);
      setPairingCode({ code: json.data.code, secondsRemaining: 600 });
      toast.success('Pairing code generated (valid for 10 minutes)');
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate pairing code');
    }
  };

  const handleRevokeDevice = async (deviceId: string, name: string) => {
    try {
      const res = await fetch(`${localAgentUrl}/agent/status/devices/${deviceId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke device');
      toast.success(`Revoked access for ${name}`);
      loadLocalAgent();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateLocalBackup = async () => {
    setCreatingLocalBackup(true);
    try {
      const res = await fetch(`${localAgentUrl}/agent/local/backup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);
      toast.success(`Local backup ${json.data.backupId} created`);
      loadLocalAgent();
    } catch (err: any) {
      toast.error(err.message || 'Local backup failed');
    } finally {
      setCreatingLocalBackup(false);
    }
  };

  /* ── Remote pairing & backup ── */
  const handlePairRemote = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairing(true);
    const cleanUrl = pairUrl.trim().replace(/\/+$/, '');
    try {
      const res = await fetch(`${cleanUrl}/agent/auth/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingCode: pairCodeInput.trim().toUpperCase(),
          deviceName: pairLabel.trim() || window.location.hostname || 'Remote Browser',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Pairing failed');

      const newPeer: RemotePeer = {
        id: json.data.deviceId,
        label: pairLabel.trim() || cleanUrl,
        agentUrl: cleanUrl,
        deviceId: json.data.deviceId,
        token: json.data.token,
        sharedKey: json.data.sharedKey,
        pairedAt: new Date().toISOString(),
      };
      addPeer(newPeer);
      toast.success(`Paired with ${newPeer.label}`);
      setPairModalOpen(false);
      setPairCodeInput('');
      setPairLabel('');
      checkAllPeers();
    } catch (err: any) {
      toast.error(err.message || 'Could not reach remote agent');
    } finally {
      setPairing(false);
    }
  };

  const handleRequestRemoteBackup = async (peer: RemotePeer) => {
    try {
      const res = await fetch(`${peer.agentUrl}/agent/backup/request`, {
        method: 'POST',
        headers: buildAgentAuthHeaders(peer.token),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Backup request rejected');

      const backupId = json.data.backupId as string;
      setRemoteJob({ peerId: peer.id, backupId, status: 'in_progress', progress: 5, step: 'Starting remote snapshot…' });

      // Poll progress
      const poll = setInterval(async () => {
        try {
          const stRes = await fetch(`${peer.agentUrl}/agent/backup/${backupId}/status`, {
            headers: buildAgentAuthHeaders(peer.token),
          });
          const stJson = await stRes.json();
          if (!stRes.ok) {
            clearInterval(poll);
            setRemoteJob((prev) => prev ? { ...prev, status: 'failed', error: stJson.message } : null);
            return;
          }
          const d = stJson.data;
          setRemoteJob({
            peerId: peer.id,
            backupId,
            status: d.status,
            progress: d.progress,
            step: d.step,
            error: d.error,
            checksumSha256: d.manifest?.checksumSha256,
          });
          if (d.status === 'completed' || d.status === 'failed') {
            clearInterval(poll);
            if (d.status === 'completed') toast.success('Remote backup ready for download!');
            else toast.error(d.error || 'Remote backup failed');
          }
        } catch (e: any) {
          clearInterval(poll);
          setRemoteJob((prev) => prev ? { ...prev, status: 'failed', error: e.message } : null);
        }
      }, 1500);
    } catch (err: any) {
      toast.error(err.message || 'Failed to request backup');
    }
  };

  const handleDownloadAndPreviewRemote = async (peer: RemotePeer, backupId: string, expectedChecksum?: string) => {
    try {
      toast.info('Downloading encrypted backup…');
      const res = await fetch(`${peer.agentUrl}/agent/backup/${backupId}/download`, {
        headers: buildAgentAuthHeaders(peer.token),
      });
      if (!res.ok) throw new Error('Download failed');

      const headerChecksum = res.headers.get('X-Backup-Checksum-SHA256') || expectedChecksum;
      const buf = await res.arrayBuffer();
      const fileBase64 = arrayBufferToBase64(buf);

      // Trigger browser download copy for safekeeping
      const blob = new Blob([buf], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bizinvoice-backup-${backupId}.zip.enc`;
      a.click();
      URL.revokeObjectURL(url);

      // Send to local agent for decryption & preview
      const prevRes = await fetch(`${localAgentUrl}/agent/local/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64, sharedKey: peer.sharedKey, expectedChecksum: headerChecksum }),
      });
      const prevJson = await prevRes.json();
      if (!prevRes.ok) throw new Error(prevJson.message || 'Preview failed');

      setPendingImport({ fileBase64, sharedKey: peer.sharedKey, expectedChecksum: headerChecksum });
      setPreviewData(prevJson.data);
      setPreviewModalOpen(true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download or preview backup');
    }
  };

  const handleManualPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualFile) {
      toast.error('Please select a .zip.enc backup file');
      return;
    }
    if (!manualFile.name.endsWith('.enc')) {
      toast.error('Unsupported file type. Please select an encrypted .zip.enc backup file.');
      return;
    }
    const MAX_BYTES = 50 * 1024 * 1024;
    if (manualFile.size === 0 || manualFile.size > MAX_BYTES) {
      toast.error('Backup file must be between 1 byte and 50 MB');
      return;
    }
    if (!manualKey.trim()) {
      toast.error('Shared encryption key is required');
      return;
    }
    try {
      const buf = await manualFile.arrayBuffer();
      const fileBase64 = arrayBufferToBase64(buf);
      const res = await fetch(`${localAgentUrl}/agent/local/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64, sharedKey: manualKey.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);

      setPendingImport({ fileBase64, sharedKey: manualKey.trim() });
      setPreviewData(json.data);
      setManualImportOpen(false);
      setPreviewModalOpen(true);
    } catch (err: any) {
      toast.error(err.message || 'Could not decrypt or preview file');
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setImporting(true);
    try {
      const res = await fetch(`${localAgentUrl}/agent/local/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingImport),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);
      toast.success(json.message || 'Database restored successfully');
      setPreviewModalOpen(false);
      setPendingImport(null);
      loadLocalAgent();
    } catch (err: any) {
      toast.error(err.message || 'Restore failed');
    } finally {
      setImporting(false);
    }
  };

  /* ── Google Drive actions ── */
  const handleUploadToDrive = async (backupId: string) => {
    setUploadingDriveId(backupId);
    try {
      const res = await fetch(`${localAgentUrl}/agent/gdrive/upload/${backupId}`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);
      toast.success('Encrypted backup uploaded to Google Drive');
      loadLocalAgent();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setUploadingDriveId(null);
    }
  };

  const handleOpenDriveAuth = async () => {
    try {
      const res = await fetch(`${localAgentUrl}/agent/gdrive/auth-url`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);
      window.open(json.data.url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCompleteDriveAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`${localAgentUrl}/agent/gdrive/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: gdriveCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message);
      toast.success('Google Drive connected');
      setGdriveCode('');
      loadLocalAgent();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDisconnectDrive = async () => {
    await fetch(`${localAgentUrl}/agent/gdrive/disconnect`, { method: 'POST' });
    toast.success('Google Drive disconnected');
    loadLocalAgent();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: 1320, width: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.3rem' }}>
            <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#0891b2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <HardDrive size={18} color="#fff" />
            </div>
            <h1 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              Remote Backup & Restore
            </h1>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginLeft: '2.6rem' }}>
            Independent background agent, encrypted Tailscale peer transfers, and Google Drive storage
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={loadLocalAgent} isLoading={loading}>
            Refresh
          </Button>
          <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={() => setManualImportOpen(true)} disabled={!localStatus?.online}>
            Import File
          </Button>
          <Button variant="primary" size="sm" icon={<Play size={14} />} onClick={handleCreateLocalBackup} isLoading={creatingLocalBackup} disabled={!localStatus?.online}>
            Backup Now
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '0.25rem', borderBottom: '2px solid var(--border-subtle)' }}>
        {([
          { id: 'device', label: 'This Device & Agent', Icon: Server },
          { id: 'remote', label: `Remote Computers (${peers.length})`, Icon: Wifi },
          { id: 'history', label: `Backup History (${localHistory.length})`, Icon: FileArchive },
          { id: 'gdrive', label: 'Google Drive', Icon: Cloud },
        ] as { id: TabId; label: string; Icon: React.FC<any> }[]).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0.6rem 1rem',
              background: 'none',
              border: 'none',
              borderBottom: tab === id ? '2px solid var(--primary-500)' : '2px solid transparent',
              marginBottom: '-2px',
              color: tab === id ? 'var(--primary-500)' : 'var(--text-muted)',
              fontSize: '0.84rem',
              fontWeight: tab === id ? 700 : 500,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>

      {/* ═══════════════════════ TAB 1: THIS DEVICE ═══════════════════════ */}
      {tab === 'device' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Agent Status Card */}
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem 1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{
                width: 46,
                height: 46,
                borderRadius: '10px',
                background: localStatus?.online ? 'rgba(22, 163, 74, 0.12)' : 'rgba(220, 38, 38, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                {localStatus?.online ? <CheckCircle2 size={24} color="#16a34a" /> : <XCircle size={24} color="#dc2626" />}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '1rem' }}>Remote Backup Agent</span>
                  <Badge variant={localStatus?.online ? 'success' : 'danger'}>
                    {localStatus?.online ? 'Running' : 'Offline'}
                  </Badge>
                </div>
                {localStatus?.online ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    Host: <strong>{localStatus.hostname}</strong> · v{localStatus.agentVersion} · Uptime: {localStatus.uptimeHuman} · Last backup:{' '}
                    {localStatus.lastBackup ? new Date(localStatus.lastBackup.createdAt).toLocaleString() : 'Never'}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    Cannot reach local agent at <code>{localAgentUrl}</code>. Start the <code>bizinvoice-agent</code> systemd service or run <code>npm run dev</code> in <code>agent/</code>.
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                type="text"
                value={localAgentUrl}
                onChange={(e) => setLocalAgentUrl(e.target.value)}
                aria-label="Local agent URL"
                style={{
                  padding: '0.42rem 0.65rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8rem',
                  width: 190,
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
            {/* Pairing Code Generator */}
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.92rem' }}>
                <KeyRound size={16} color="var(--primary-500)" />
                Allow Another Computer to Pull Backups
              </div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                Generate a one-time pairing code on this computer, then enter it on your remote computer (Computer B) along with this computer&apos;s Tailscale IP.
              </p>

              {pairingCode ? (
                <div style={{
                  padding: '0.9rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                  border: '1px dashed var(--primary-500)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, letterSpacing: '0.2em', fontFamily: 'monospace', color: 'var(--primary-500)' }}>
                      {pairingCode.code}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      Single-use · Expires in ~{Math.ceil(pairingCode.secondsRemaining / 60)} min
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Copy size={13} />}
                    onClick={() => {
                      navigator.clipboard.writeText(pairingCode.code);
                      toast.success('Pairing code copied');
                    }}
                  >
                    Copy
                  </Button>
                </div>
              ) : (
                <div>
                  <Button variant="primary" size="sm" icon={<KeyRound size={14} />} onClick={handleGeneratePairing} disabled={!localStatus?.online}>
                    Generate Pairing Code
                  </Button>
                </div>
              )}
            </div>

            {/* Registered Remote Devices */}
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.92rem' }}>
                <ShieldCheck size={16} color="#16a34a" />
                Authorized Remote Devices ({registeredDevices.length})
              </div>
              {registeredDevices.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '1rem 0' }}>
                  No remote devices paired yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: 200, overflowY: 'auto' }}>
                  {registeredDevices.map((d) => (
                    <div
                      key={d.deviceId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.6rem 0.75rem',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{d.deviceName}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          {d.ipAddress || 'unknown IP'} · Last seen {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : 'Never'}
                        </div>
                      </div>
                      <Button variant="danger" size="sm" icon={<Trash2 size={12} />} onClick={() => handleRevokeDevice(d.deviceId, d.deviceName)}>
                        Revoke
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Agent Logs */}
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
          }}>
            <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.88rem' }}>
              <Terminal size={15} color="var(--primary-500)" />
              Recent Agent Logs
            </div>
            <div style={{ maxHeight: 240, overflowY: 'auto', padding: '0.75rem 1rem', fontFamily: 'monospace', fontSize: '0.76rem', background: 'var(--bg-app)' }}>
              {logs.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }}>No log entries recorded today.</div>
              ) : (
                logs.map((l, idx) => (
                  <div key={idx} style={{ padding: '0.2rem 0', borderBottom: '1px solid var(--border-subtle)', color: (l.level ?? 30) >= 50 ? '#dc2626' : 'var(--text-secondary)' }}>
                    <span style={{ color: 'var(--text-muted)' }}>[{l.time ? new Date(l.time).toLocaleTimeString() : '--'}] </span>
                    <span>{l.msg || JSON.stringify(l)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════ TAB 2: REMOTE DEVICES ═══════════════════════ */}
      {tab === 'remote' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Connect to another computer over Tailscale to request, download, and restore its latest database snapshot.
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={checkAllPeers}>
                Check Status
              </Button>
              <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setPairModalOpen(true)}>
                Pair Computer
              </Button>
            </div>
          </div>

          {remoteJob && (
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--primary-500)',
              borderRadius: 'var(--radius-lg)',
              padding: '1rem 1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', fontWeight: 700 }}>
                <span>Remote Backup Job: {remoteJob.backupId}</span>
                <span>{remoteJob.progress}% — {remoteJob.step}</span>
              </div>
              <div style={{ height: 8, borderRadius: 4, background: 'var(--bg-app)', overflow: 'hidden' }}>
                <div style={{ width: `${remoteJob.progress}%`, height: '100%', background: remoteJob.status === 'failed' ? '#dc2626' : '#0891b2', transition: 'width 0.3s' }} />
              </div>
              {remoteJob.status === 'completed' && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Download size={14} />}
                    onClick={() => {
                      const peer = peers.find((p) => p.id === remoteJob.peerId);
                      if (peer) handleDownloadAndPreviewRemote(peer, remoteJob.backupId, remoteJob.checksumSha256);
                    }}
                  >
                    Download & Preview Import
                  </Button>
                </div>
              )}
              {remoteJob.error && <div style={{ color: '#dc2626', fontSize: '0.8rem' }}>{remoteJob.error}</div>}
            </div>
          )}

          {peers.length === 0 ? (
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-lg)',
              padding: '3rem',
              textAlign: 'center',
              color: 'var(--text-muted)',
            }}>
              No remote computers paired yet. Click <strong>Pair Computer</strong> to add Computer A.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
              {peers.map((peer) => {
                const online = peer.lastStatus?.online ?? false;
                return (
                  <div
                    key={peer.id}
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-lg)',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.85rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>{peer.label}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>{peer.agentUrl}</div>
                      </div>
                      <Badge variant={online ? 'success' : 'danger'}>
                        {online ? <><Wifi size={11} /> Online</> : <><WifiOff size={11} /> Offline</>}
                      </Badge>
                    </div>

                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      <div>Host: <strong>{peer.lastStatus?.hostname || 'Unknown'}</strong> · Uptime: {peer.lastStatus?.uptimeHuman || '—'}</div>
                      <div>Last backup: {peer.lastStatus?.lastBackupAt ? new Date(peer.lastStatus.lastBackupAt).toLocaleString() : 'Unknown'}</div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: 'auto', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Download size={13} />}
                        onClick={() => handleRequestRemoteBackup(peer)}
                        disabled={!online}
                      >
                        Request Backup
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        icon={<Trash2 size={13} />}
                        onClick={() => removePeer(peer.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════ TAB 3: BACKUP HISTORY ═══════════════════════ */}
      {tab === 'history' && (
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg)',
          overflow: 'hidden',
        }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ background: 'var(--bg-app)', borderBottom: '1px solid var(--border-subtle)' }}>
                  {['Backup ID', 'Created', 'Status', 'Size', 'SHA-256', 'Actions'].map((h, i) => (
                    <th key={h} style={{ padding: '0.75rem 1rem', textAlign: i === 5 ? 'right' : 'left', color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.75rem', textTransform: 'uppercase' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {localHistory.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                      No local backups found. Click <strong>Backup Now</strong> to create a snapshot.
                    </td>
                  </tr>
                )}
                {localHistory.map((b) => (
                  <tr key={b.backupId} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontFamily: 'monospace', fontWeight: 600 }}>{b.backupId}</td>
                    <td style={{ padding: '0.75rem 1rem', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                      <Clock size={11} style={{ display: 'inline', marginRight: 4 }} />
                      {new Date(b.createdAt).toLocaleString()}
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <Badge variant={b.status === 'completed' ? 'success' : b.status === 'failed' ? 'danger' : 'warning'}>
                        {b.status}
                      </Badge>
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>{formatBytes(b.encryptedSizeBytes)}</td>
                    <td style={{ padding: '0.75rem 1rem', fontFamily: 'monospace', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      {b.checksumSha256 ? `${b.checksumSha256.slice(0, 14)}…` : '—'}
                    </td>
                    <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                      {b.status === 'completed' && (
                        <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                          <a
                            href={`${localAgentUrl}/agent/local/download/${b.backupId}`}
                            style={{ textDecoration: 'none' }}
                          >
                            <Button variant="secondary" size="sm" icon={<Download size={12} />}>
                              Download
                            </Button>
                          </a>
                          {gdriveStatus?.connected && (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Cloud size={12} />}
                              isLoading={uploadingDriveId === b.backupId}
                              onClick={() => handleUploadToDrive(b.backupId)}
                            >
                              Upload to Drive
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ═══════════════════════ TAB 4: GOOGLE DRIVE ═══════════════════════ */}
      {tab === 'gdrive' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem 1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '1rem' }}>
                <Cloud size={18} color="#2563eb" />
                Google Drive Encrypted Storage
                <Badge variant={gdriveStatus?.connected ? 'success' : 'neutral'}>
                  {gdriveStatus?.connected ? 'Connected' : 'Not Connected'}
                </Badge>
              </div>
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Uses minimum <code>drive.file</code> scope. Only encrypted <code>.zip.enc</code> archives are uploaded.
              </p>
            </div>
            {gdriveStatus?.connected ? (
              <Button variant="danger" size="sm" onClick={handleDisconnectDrive}>
                Disconnect Drive
              </Button>
            ) : (
              <Button variant="primary" size="sm" icon={<Cloud size={14} />} onClick={handleOpenDriveAuth} disabled={!gdriveStatus?.configured}>
                Connect Google Drive
              </Button>
            )}
          </div>

          {!gdriveStatus?.configured && (
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              fontSize: '0.82rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.55,
            }}>
              <strong>Setup Required:</strong> To enable Google Drive backup uploads, add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to <code>agent/.env</code> and restart the <code>bizinvoice-agent</code> service.
            </div>
          )}

          {gdriveStatus?.configured && !gdriveStatus.connected && (
            <form onSubmit={handleCompleteDriveAuth} style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              display: 'flex',
              gap: '0.75rem',
              alignItems: 'center',
            }}>
              <input
                type="text"
                placeholder="Paste OAuth authorization code from Google…"
                value={gdriveCode}
                onChange={(e) => setGdriveCode(e.target.value)}
                required
                style={{
                  flex: 1,
                  padding: '0.55rem 0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '0.83rem',
                }}
              />
              <Button type="submit" variant="primary" size="sm">Complete Connection</Button>
            </form>
          )}

          {gdriveStatus?.connected && (
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-lg)',
              overflow: 'hidden',
            }}>
              <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--border-subtle)', fontWeight: 700, fontSize: '0.88rem' }}>
                Backups in Google Drive ({gdriveFiles.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-app)', borderBottom: '1px solid var(--border-subtle)' }}>
                    {['File Name', 'Created', 'Size', 'Metadata'].map((h) => (
                      <th key={h} style={{ padding: '0.7rem 1rem', textAlign: 'left', color: 'var(--text-muted)', fontSize: '0.75rem', textTransform: 'uppercase' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {gdriveFiles.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>No backups uploaded to Drive yet.</td>
                    </tr>
                  )}
                  {gdriveFiles.map((f) => (
                    <tr key={f.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.7rem 1rem', fontFamily: 'monospace', fontWeight: 600 }}>{f.name}</td>
                      <td style={{ padding: '0.7rem 1rem', color: 'var(--text-muted)' }}>{new Date(f.createdTime).toLocaleString()}</td>
                      <td style={{ padding: '0.7rem 1rem' }}>{formatBytes(Number(f.size || 0))}</td>
                      <td style={{ padding: '0.7rem 1rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>{f.description || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════ PAIR COMPUTER MODAL ═══════════════════════ */}
      <Modal isOpen={pairModalOpen} onClose={() => setPairModalOpen(false)} title="Pair Remote Computer" maxWidth="460px">
        <form onSubmit={handlePairRemote} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Computer Label</label>
            <input
              type="text"
              required
              placeholder="e.g. Office Desktop (Computer A)"
              value={pairLabel}
              onChange={(e) => setPairLabel(e.target.value)}
              style={{ width: '100%', padding: '0.55rem 0.75rem', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Tailscale Agent URL</label>
            <input
              type="url"
              required
              placeholder="http://100.64.0.12:7731"
              value={pairUrl}
              onChange={(e) => setPairUrl(e.target.value)}
              style={{ width: '100%', padding: '0.55rem 0.75rem', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', boxSizing: 'border-box', fontFamily: 'monospace' }}
            />
          </div>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>8-Character Pairing Code</label>
            <input
              type="text"
              required
              placeholder="ABCD2345"
              value={pairCodeInput}
              onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
              style={{ width: '100%', padding: '0.55rem 0.75rem', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', boxSizing: 'border-box', fontFamily: 'monospace', letterSpacing: '0.15em' }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
            <Button type="button" variant="secondary" onClick={() => setPairModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={pairing}>Pair Computer</Button>
          </div>
        </form>
      </Modal>

      {/* ═══════════════════════ MANUAL IMPORT FILE MODAL ═══════════════════════ */}
      <Modal isOpen={manualImportOpen} onClose={() => setManualImportOpen(false)} title="Import Encrypted Backup File" maxWidth="460px">
        <form onSubmit={handleManualPreview} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Backup File (.zip.enc)</label>
            <input
              type="file"
              accept=".enc"
              required
              onChange={(e) => setManualFile(e.target.files?.[0] || null)}
              style={{ width: '100%', fontSize: '0.82rem' }}
            />
          </div>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Shared Encryption Key</label>
            <input
              type="password"
              required
              placeholder="Paste the device sharedKey or master secret"
              value={manualKey}
              onChange={(e) => setManualKey(e.target.value)}
              style={{ width: '100%', padding: '0.55rem 0.75rem', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', boxSizing: 'border-box', fontFamily: 'monospace' }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
            <Button type="button" variant="secondary" onClick={() => setManualImportOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Decrypt & Preview</Button>
          </div>
        </form>
      </Modal>

      {/* ═══════════════════════ IMPORT PREVIEW MODAL ═══════════════════════ */}
      <ImportPreviewModal
        isOpen={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        preview={previewData}
        onConfirmImport={handleConfirmImport}
        importing={importing}
      />
    </div>
  );
};


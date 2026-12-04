import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface RemotePeer {
  id: string;
  label: string;
  agentUrl: string;      // e.g. http://100.64.0.12:7731
  deviceId: string;
  token: string;
  sharedKey: string;
  pairedAt: string;
  lastStatus?: {
    online: boolean;
    hostname?: string;
    agentVersion?: string;
    uptimeHuman?: string;
    lastBackupAt?: string | null;
    checkedAt: string;
  };
}

export interface BackupManifest {
  backupId: string;
  schemaVersion: string;
  agentVersion: string;
  createdAt: string;
  hostname: string;
  databaseName: string;
  tableCounts: Record<string, number>;
  dumpSizeBytes: number;
  archiveSizeBytes: number;
  encryptedSizeBytes: number;
  checksumSha256: string;
  archiveChecksumSha256: string;
  requestedByDevice: string;
  status: 'completed' | 'failed' | 'in_progress';
  error?: string;
}

interface BackupStoreState {
  localAgentUrl: string;
  peers: RemotePeer[];
  setLocalAgentUrl: (url: string) => void;
  addPeer: (peer: RemotePeer) => void;
  removePeer: (id: string) => void;
  updatePeerStatus: (id: string, status: RemotePeer['lastStatus']) => void;
}

export const useBackupStore = create<BackupStoreState>()(
  persist(
    (set) => ({
      localAgentUrl: 'http://127.0.0.1:7731',
      peers: [],
      setLocalAgentUrl: (url) => set({ localAgentUrl: url.replace(/\/+$/, '') }),
      addPeer: (peer) =>
        set((s) => ({
          peers: [...s.peers.filter((p) => p.id !== peer.id), peer],
        })),
      removePeer: (id) =>
        set((s) => ({
          peers: s.peers.filter((p) => p.id !== id),
        })),
      updatePeerStatus: (id, status) =>
        set((s) => ({
          peers: s.peers.map((p) => (p.id === id ? { ...p, lastStatus: status } : p)),
        })),
    }),
    { name: 'bizinvoice-backup-peers' }
  )
);

/** Build signed auth headers for communicating with a paired remote agent */
export function buildAgentAuthHeaders(token: string): Record<string, string> {
  const nonce =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return {
    Authorization: `Bearer ${token}`,
    'X-Request-Timestamp': String(Date.now()),
    'X-Request-Nonce': nonce,
  };
}


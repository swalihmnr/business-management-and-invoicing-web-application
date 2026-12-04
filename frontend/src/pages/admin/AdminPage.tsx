import React, { useEffect, useState, useCallback } from 'react';
import { apiClient } from '../../api/axios';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { toast } from 'sonner';
import {
  Users,
  ShieldCheck,
  Activity,
  UserPlus,
  Ban,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Search,
  Building2,
  FileText,
  CreditCard,
  UserCheck,
  UserX,
  AlertTriangle,
  Lock,
  Eye,
  TrendingUp,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useAuthStore, type UserRole } from '../../store/auth.store';
import { LicensingAdminTab } from '../../components/admin/LicensingAdminTab';
import { useSearchParams } from 'react-router-dom';

/* ─────────────── Types ─────────────── */
interface AdminOverview {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  inactiveUsers: number;
  totalBusinesses: number;
  totalInvoices: number;
  totalPayments: number;
}

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  isSuspended: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  activeSessions: number;
  business?: { id: string; name: string } | null;
}

interface AuditLogEntry {
  id: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  ipAddress: string | null;
  createdAt: string;
  user?: { id: string; name: string; email: string; role: string } | null;
}

type TabId = 'overview' | 'users' | 'roles' | 'audit' | 'licensing';

const ROLES: UserRole[] = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'ACCOUNTANT', 'EMPLOYEE', 'READONLY'];

const ROLE_COLORS: Record<string, string> = {
  SUPER_ADMIN: '#7c3aed',
  ADMIN: '#dc2626',
  MANAGER: '#d97706',
  ACCOUNTANT: '#0891b2',
  EMPLOYEE: '#16a34a',
  READONLY: '#6b7280',
};

const ACTION_BADGE: Record<string, 'danger' | 'warning' | 'success' | 'info' | 'neutral'> = {
  DELETE: 'danger',
  SUSPEND: 'danger',
  FAILED: 'danger',
  REVOKE: 'warning',
  UPDATE: 'info',
  LOGIN: 'success',
  CREATE: 'success',
  REGISTER: 'success',
};

function getActionVariant(action: string): 'danger' | 'warning' | 'success' | 'info' | 'neutral' {
  for (const [key, variant] of Object.entries(ACTION_BADGE)) {
    if (action.includes(key)) return variant;
  }
  return 'neutral';
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(dateStr: string | null): string {
  if (!dateStr) return 'Never';
  const d = new Date(dateStr);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/* ─────────────── Stat Card ─────────────── */
interface StatCardProps {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  color?: string;
  sub?: string;
}
const StatCard: React.FC<StatCardProps> = ({ label, value, icon, color = 'var(--primary-500)', sub }) => (
  <div style={{
    background: 'var(--bg-card)',
    border: '1px solid var(--border-subtle)',
    borderRadius: 'var(--radius-lg)',
    padding: '1.25rem 1.5rem',
    display: 'flex',
    alignItems: 'flex-start',
    gap: '1rem',
  }}>
    <div style={{
      width: 44,
      height: 44,
      borderRadius: '10px',
      background: color + '1a',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color,
      flexShrink: 0,
    }}>
      {icon}
    </div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 500, letterSpacing: '0.02em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: '1.9rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, marginTop: '0.15rem' }}>{value}</div>
      {sub && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>{sub}</div>}
    </div>
  </div>
);

/* ─────────────── Main Component ─────────────── */
export const AdminPage: React.FC = () => {
  const { user: currentUser, isAdmin } = useAuthStore();
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'licensing' ? 'licensing' : 'overview';
  const [tab, setTab] = useState<TabId>(initialTab);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [rolesMatrix, setRolesMatrix] = useState<Record<string, string[]>>({});
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const USERS_PER_PAGE = 10;
  const AUDIT_PER_PAGE = 15;

  // Create user modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('EMPLOYEE');
  const [creating, setCreating] = useState(false);

  // Action loading states
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

  const setAction = (key: string, val: boolean) =>
    setActionLoading((prev) => ({ ...prev, [key]: val }));

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, uRes, rRes, aRes] = await Promise.all([
        apiClient.get('/admin/overview'),
        apiClient.get('/admin/users', { params: { limit: 200 } }),
        apiClient.get('/admin/roles'),
        apiClient.get('/admin/audit-logs', { params: { limit: 200 } }),
      ]);
      setOverview(ovRes.data.data);
      setUsers(uRes.data.data || []);
      setRolesMatrix(rRes.data.data || {});
      setAuditLogs(aRes.data.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin()) loadAll();
  }, [isAdmin, loadAll]);

  if (!isAdmin()) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: '1rem' }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Lock size={30} color="#dc2626" />
        </div>
        <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Access Denied</h2>
        <p style={{ color: 'var(--text-muted)', textAlign: 'center', maxWidth: 320 }}>
          Administrator privileges are required to view this control panel.
        </p>
      </div>
    );
  }

  /* ── Handlers ── */
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    // Client-side validation
    const trimmedName = newName.trim();
    const trimmedEmail = newEmail.trim();
    if (trimmedName.length < 2 || !/[a-zA-Z]/.test(trimmedName)) {
      toast.error('Name must be at least 2 characters and contain letters');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    setCreating(true);
    try {
      await apiClient.post('/admin/users', {
        name: trimmedName,
        email: trimmedEmail,
        password: newPassword,
        role: newRole,
      });
      toast.success('User created successfully');
      setCreateOpen(false);
      setNewName(''); setNewEmail(''); setNewPassword(''); setNewRole('EMPLOYEE');
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create user');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateUser = async (id: string, patch: Partial<{ role: UserRole; isActive: boolean; isSuspended: boolean }>, key: string) => {
    setAction(key, true);
    try {
      await apiClient.patch(`/admin/users/${id}`, patch);
      toast.success('User updated');
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update user');
    } finally {
      setAction(key, false);
    }
  };

  const handleRevokeSessions = async (id: string, name: string) => {
    setAction(`revoke-${id}`, true);
    try {
      const res = await apiClient.post(`/admin/users/${id}/revoke-sessions`);
      toast.success(res.data.message || `Sessions revoked for ${name}`);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to revoke sessions');
    } finally {
      setAction(`revoke-${id}`, false);
    }
  };

  /* ── Filtered / Paginated Data ── */
  const filteredUsers = users.filter((u) => {
    const matchSearch =
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase()) ||
      (u.business?.name || '').toLowerCase().includes(userSearch.toLowerCase());
    const matchRole = roleFilter ? u.role === roleFilter : true;
    const matchStatus = statusFilter === 'active' ? (u.isActive && !u.isSuspended) :
      statusFilter === 'suspended' ? u.isSuspended :
      statusFilter === 'inactive' ? (!u.isActive && !u.isSuspended) : true;
    return matchSearch && matchRole && matchStatus;
  });
  const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PER_PAGE));
  const pagedUsers = filteredUsers.slice((userPage - 1) * USERS_PER_PAGE, userPage * USERS_PER_PAGE);

  const filteredAudit = auditLogs.filter((l) =>
    l.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
    (l.user?.name || '').toLowerCase().includes(auditSearch.toLowerCase()) ||
    (l.user?.email || '').toLowerCase().includes(auditSearch.toLowerCase())
  );
  const totalAuditPages = Math.max(1, Math.ceil(filteredAudit.length / AUDIT_PER_PAGE));
  const pagedAudit = filteredAudit.slice((auditPage - 1) * AUDIT_PER_PAGE, auditPage * AUDIT_PER_PAGE);

  /* ── All permissions list from roles matrix ── */
  const allPerms = Array.from(new Set(Object.values(rolesMatrix).flat())).sort();

  /* ═══════════════════════════════════════════════════════
     RENDER
  ═══════════════════════════════════════════════════════ */
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

      {/* ── Page Header ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.3rem' }}>
            <div style={{ width: 32, height: 32, borderRadius: '8px', background: 'var(--primary-600)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShieldCheck size={18} color="#fff" />
            </div>
            <h1 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>Admin Control Panel</h1>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginLeft: '2.6rem' }}>
            Manage users, roles, sessions, and system activity
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
          <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={loadAll} isLoading={loading}>
            Refresh
          </Button>
          <Button variant="primary" size="sm" icon={<UserPlus size={14} />} onClick={() => setCreateOpen(true)}>
            Add User
          </Button>
        </div>
      </div>

      {/* ── Tab Navigation ── */}
      <div style={{
        display: 'flex',
        gap: '0.25rem',
        borderBottom: '2px solid var(--border-subtle)',
        paddingBottom: '0',
      }}>
        {([
          { id: 'overview', label: 'Overview', Icon: TrendingUp },
          { id: 'licensing', label: 'Plans & License Approvals', Icon: ShieldCheck },
          { id: 'users', label: `Users${users.length ? ` (${users.length})` : ''}`, Icon: Users },
          { id: 'roles', label: 'Roles & Permissions', Icon: KeyRound },
          { id: 'audit', label: 'Audit Logs', Icon: Activity },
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
              transition: 'color 0.15s',
              whiteSpace: 'nowrap',
            }}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>

      {/* ════════════════════════════════
          OVERVIEW TAB
      ════════════════════════════════ */}
      {tab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* KPI Grid */}
          {overview ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '1rem' }}>
              <StatCard
                label="Total Users"
                value={overview.totalUsers}
                icon={<Users size={22} />}
                color="var(--primary-500)"
                sub="All registered accounts"
              />
              <StatCard
                label="Active Users"
                value={overview.activeUsers}
                icon={<UserCheck size={22} />}
                color="#16a34a"
                sub="Verified & unrestricted"
              />
              <StatCard
                label="Suspended"
                value={overview.suspendedUsers}
                icon={<UserX size={22} />}
                color="#dc2626"
                sub="Access restricted"
              />
              <StatCard
                label="Inactive"
                value={overview.inactiveUsers}
                icon={<AlertTriangle size={22} />}
                color="#d97706"
                sub="Not yet active"
              />
              <StatCard
                label="Businesses"
                value={overview.totalBusinesses}
                icon={<Building2 size={22} />}
                color="#7c3aed"
                sub="Registered organizations"
              />
              <StatCard
                label="Total Invoices"
                value={overview.totalInvoices}
                icon={<FileText size={22} />}
                color="#0891b2"
                sub="All time"
              />
              <StatCard
                label="Total Payments"
                value={overview.totalPayments}
                icon={<CreditCard size={22} />}
                color="#059669"
                sub="Recorded transactions"
              />
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
              {loading ? 'Loading overview…' : 'No data available.'}
            </div>
          )}

          {/* Recent Audit Feed */}
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
          }}>
            <div style={{
              padding: '1rem 1.25rem',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.9rem' }}>
                <Activity size={16} color="var(--primary-500)" />
                Recent Activity
              </div>
              <button
                type="button"
                onClick={() => setTab('audit')}
                style={{ fontSize: '0.78rem', color: 'var(--primary-500)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
              >
                View all →
              </button>
            </div>
            <div style={{ maxHeight: 320, overflowY: 'auto' }}>
              {auditLogs.slice(0, 10).map((log) => (
                <div
                  key={log.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.75rem 1.25rem',
                    borderBottom: '1px solid var(--border-subtle)',
                    fontSize: '0.82rem',
                  }}
                >
                  <div style={{ flexShrink: 0 }}>
                    <Badge variant={getActionVariant(log.action)}>{log.action.replace(/_/g, ' ')}</Badge>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {log.user ? log.user.name : 'System'}
                    </span>
                    {log.resourceType && (
                      <span style={{ color: 'var(--text-muted)' }}> · {log.resourceType}</span>
                    )}
                  </div>
                  <div style={{ flexShrink: 0, color: 'var(--text-muted)', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <Clock size={11} />
                    {formatDateShort(log.createdAt)}
                  </div>
                </div>
              ))}
              {auditLogs.length === 0 && !loading && (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>No activity yet.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════
          USERS TAB
      ════════════════════════════════ */}
      {tab === 'users' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Filters Bar */}
          <div style={{
            display: 'flex',
            gap: '0.75rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '0.85rem 1rem',
          }}>
            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 340 }}>
              <Search size={14} style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                type="text"
                placeholder="Search by name, email or business…"
                value={userSearch}
                onChange={(e) => { setUserSearch(e.target.value); setUserPage(1); }}
                style={{
                  width: '100%',
                  paddingLeft: '2.1rem',
                  paddingRight: '0.75rem',
                  paddingTop: '0.5rem',
                  paddingBottom: '0.5rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '0.83rem',
                }}
              />
              {userSearch && (
                <button
                  type="button"
                  onClick={() => { setUserSearch(''); setUserPage(1); }}
                  style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <select
              value={roleFilter}
              onChange={(e) => { setRoleFilter(e.target.value); setUserPage(1); }}
              style={{ padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)', fontSize: '0.83rem' }}
            >
              <option value="">All Roles</option>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setUserPage(1); }}
              style={{ padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)', fontSize: '0.83rem' }}
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="inactive">Inactive</option>
            </select>
            <div style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {filteredUsers.length} of {users.length} users
            </div>
          </div>

          {/* Users Table */}
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
          }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-app)', borderBottom: '1px solid var(--border-subtle)' }}>
                    {['User', 'Business', 'Role', 'Status', 'Sessions', 'Last Login', 'Actions'].map((h, i) => (
                      <th
                        key={h}
                        style={{
                          padding: '0.75rem 1rem',
                          textAlign: i === 6 ? 'right' : 'left',
                          color: 'var(--text-muted)',
                          fontWeight: 600,
                          fontSize: '0.76rem',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        No users match the current filters.
                      </td>
                    </tr>
                  )}
                  {pagedUsers.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} style={{ borderBottom: '1px solid var(--border-subtle)', transition: 'background 0.1s' }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover, rgba(0,0,0,0.03))')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = '')}
                      >
                        {/* User */}
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                            <div style={{
                              width: 34,
                              height: 34,
                              borderRadius: '50%',
                              background: ROLE_COLORS[u.role] + '20',
                              color: ROLE_COLORS[u.role],
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                              fontSize: '0.85rem',
                              flexShrink: 0,
                            }}>
                              {u.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {u.name}
                                {isSelf && <span style={{ marginLeft: '0.4rem', fontSize: '0.7rem', color: 'var(--primary-500)', fontWeight: 600 }}>(You)</span>}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{u.email}</div>
                            </div>
                          </div>
                        </td>

                        {/* Business */}
                        <td style={{ padding: '0.85rem 1rem' }}>
                          {u.business ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                              <Building2 size={12} />
                              {u.business.name}
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>—</span>
                          )}
                        </td>

                        {/* Role */}
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <select
                            value={u.role}
                            disabled={isSelf}
                            onChange={(e) => handleUpdateUser(u.id, { role: e.target.value as UserRole }, `role-${u.id}`)}
                            style={{
                              padding: '0.3rem 0.5rem',
                              borderRadius: '6px',
                              background: ROLE_COLORS[u.role] + '15',
                              border: '1px solid ' + ROLE_COLORS[u.role] + '40',
                              color: ROLE_COLORS[u.role],
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: isSelf ? 'default' : 'pointer',
                            }}
                          >
                            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                          </select>
                        </td>

                        {/* Status */}
                        <td style={{ padding: '0.85rem 1rem' }}>
                          {u.isSuspended ? (
                            <Badge variant="danger">Suspended</Badge>
                          ) : u.isActive ? (
                            <Badge variant="success">Active</Badge>
                          ) : (
                            <Badge variant="neutral">Inactive</Badge>
                          )}
                        </td>

                        {/* Sessions */}
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem' }}>
                            <Eye size={12} color="var(--text-muted)" />
                            <span style={{ fontWeight: 600 }}>{u.activeSessions}</span>
                            <span style={{ color: 'var(--text-muted)' }}>active</span>
                          </div>
                        </td>

                        {/* Last Login */}
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                            <Clock size={11} />
                            {formatDateShort(u.lastLoginAt)}
                          </div>
                          {u.lastLoginAt && (
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                              {new Date(u.lastLoginAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </div>
                          )}
                        </td>

                        {/* Actions */}
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {!isSelf && (
                              <Button
                                variant={u.isSuspended ? 'secondary' : 'danger'}
                                size="sm"
                                icon={u.isSuspended ? <CheckCircle2 size={12} /> : <Ban size={12} />}
                                isLoading={actionLoading[`suspend-${u.id}`]}
                                onClick={() => handleUpdateUser(u.id, { isSuspended: !u.isSuspended }, `suspend-${u.id}`)}
                              >
                                {u.isSuspended ? 'Restore' : 'Suspend'}
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Lock size={12} />}
                              isLoading={actionLoading[`revoke-${u.id}`]}
                              onClick={() => handleRevokeSessions(u.id, u.name)}
                            >
                              Revoke
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalUserPages > 1 && (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0.75rem 1rem',
                borderTop: '1px solid var(--border-subtle)',
                fontSize: '0.8rem',
                color: 'var(--text-muted)',
              }}>
                <span>Page {userPage} of {totalUserPages}</span>
                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  <button
                    type="button"
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    disabled={userPage === 1}
                    style={{ padding: '0.3rem 0.5rem', borderRadius: '5px', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', cursor: userPage === 1 ? 'not-allowed' : 'pointer', opacity: userPage === 1 ? 0.4 : 1, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center' }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserPage((p) => Math.min(totalUserPages, p + 1))}
                    disabled={userPage === totalUserPages}
                    style={{ padding: '0.3rem 0.5rem', borderRadius: '5px', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', cursor: userPage === totalUserPages ? 'not-allowed' : 'pointer', opacity: userPage === totalUserPages ? 0.4 : 1, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center' }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ════════════════════════════════
          ROLES & PERMISSIONS TAB
      ════════════════════════════════ */}
      {tab === 'roles' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Permission matrix — checkmarks show what each role is allowed to do.
          </div>

          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
          }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-app)', borderBottom: '2px solid var(--border-subtle)' }}>
                    <th style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-muted)', fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.04em', minWidth: 180, position: 'sticky', left: 0, background: 'var(--bg-app)', zIndex: 1 }}>
                      Permission
                    </th>
                    {ROLES.map((role) => (
                      <th
                        key={role}
                        style={{
                          padding: '0.75rem 0.6rem',
                          textAlign: 'center',
                          fontWeight: 700,
                          color: ROLE_COLORS[role],
                          fontSize: '0.72rem',
                          whiteSpace: 'nowrap',
                          minWidth: 90,
                        }}
                      >
                        <div style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '0.2rem 0.5rem',
                          borderRadius: '5px',
                          background: ROLE_COLORS[role] + '15',
                          border: '1px solid ' + ROLE_COLORS[role] + '30',
                        }}>
                          {role}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {allPerms.map((perm, idx) => {
                    const [group, action] = perm.split('.');
                    return (
                      <tr key={perm} style={{ borderBottom: '1px solid var(--border-subtle)', background: idx % 2 === 0 ? 'transparent' : 'var(--bg-app, rgba(0,0,0,0.015))' }}>
                        <td style={{ padding: '0.65rem 1rem', position: 'sticky', left: 0, background: idx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-app)', zIndex: 1 }}>
                          <span style={{ fontWeight: 600, color: 'var(--text-secondary)', fontSize: '0.78rem' }}>{group}</span>
                          <span style={{ color: 'var(--text-muted)' }}>.</span>
                          <span style={{ color: 'var(--text-primary)', fontSize: '0.78rem' }}>{action}</span>
                        </td>
                        {ROLES.map((role) => {
                          const has = (rolesMatrix[role] || []).includes(perm);
                          return (
                            <td key={role} style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>
                              {has ? (
                                <CheckCircle2 size={16} color="#16a34a" />
                              ) : (
                                <X size={14} color="var(--border-medium)" strokeWidth={2.5} />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════
          AUDIT LOGS TAB
      ════════════════════════════════ */}
      {tab === 'audit' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Search bar */}
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '0.85rem 1rem',
            display: 'flex',
            gap: '0.75rem',
            alignItems: 'center',
            flexWrap: 'wrap',
          }}>
            <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
              <Search size={14} style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                type="text"
                placeholder="Filter by action or user…"
                value={auditSearch}
                onChange={(e) => { setAuditSearch(e.target.value); setAuditPage(1); }}
                style={{
                  width: '100%',
                  paddingLeft: '2.1rem',
                  paddingRight: '0.75rem',
                  paddingTop: '0.5rem',
                  paddingBottom: '0.5rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '0.83rem',
                }}
              />
            </div>
            <div style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {filteredAudit.length} entries
            </div>
          </div>

          {/* Table */}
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
                    {['Timestamp', 'Actor', 'Action', 'Resource', 'IP Address'].map((h) => (
                      <th key={h} style={{ padding: '0.7rem 1rem', textAlign: 'left', color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedAudit.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        No audit entries match your filter.
                      </td>
                    </tr>
                  )}
                  {pagedAudit.map((log, idx) => (
                    <tr
                      key={log.id}
                      style={{
                        borderBottom: '1px solid var(--border-subtle)',
                        background: idx % 2 === 0 ? 'transparent' : 'var(--bg-app, rgba(0,0,0,0.015))',
                      }}
                    >
                      <td style={{ padding: '0.7rem 1rem', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                          <Clock size={11} />
                          {formatDate(log.createdAt)}
                        </div>
                      </td>
                      <td style={{ padding: '0.7rem 1rem' }}>
                        {log.user ? (
                          <div>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{log.user.name}</div>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{log.user.email}</div>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>System / Anonymous</span>
                        )}
                      </td>
                      <td style={{ padding: '0.7rem 1rem' }}>
                        <Badge variant={getActionVariant(log.action)}>
                          {log.action.replace(/_/g, ' ')}
                        </Badge>
                      </td>
                      <td style={{ padding: '0.7rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                        {log.resourceType ? (
                          <>
                            <span style={{ fontWeight: 600 }}>{log.resourceType}</span>
                            {log.resourceId && (
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}> #{log.resourceId.slice(0, 8)}…</span>
                            )}
                          </>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '0.7rem 1rem', color: 'var(--text-muted)', fontSize: '0.78rem', fontFamily: 'monospace' }}>
                        {log.ipAddress || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalAuditPages > 1 && (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0.75rem 1rem',
                borderTop: '1px solid var(--border-subtle)',
                fontSize: '0.8rem',
                color: 'var(--text-muted)',
              }}>
                <span>Page {auditPage} of {totalAuditPages} · {filteredAudit.length} total entries</span>
                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  <button
                    type="button"
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    disabled={auditPage === 1}
                    style={{ padding: '0.3rem 0.5rem', borderRadius: '5px', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', cursor: auditPage === 1 ? 'not-allowed' : 'pointer', opacity: auditPage === 1 ? 0.4 : 1, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center' }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
                    disabled={auditPage === totalAuditPages}
                    style={{ padding: '0.3rem 0.5rem', borderRadius: '5px', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', cursor: auditPage === totalAuditPages ? 'not-allowed' : 'pointer', opacity: auditPage === totalAuditPages ? 0.4 : 1, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center' }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'licensing' && (
        <LicensingAdminTab defaultEmail={currentUser?.email || ''} />
      )}

      {/* ═══════════════════════════
          CREATE USER MODAL
      ═══════════════════════════ */}
      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Create New User" maxWidth="480px">
        <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {[
            { label: 'Full Name', type: 'text', value: newName, setter: setNewName, placeholder: 'e.g. Rahul Sharma' },
            { label: 'Email Address', type: 'email', value: newEmail, setter: setNewEmail, placeholder: 'user@example.com' },
            { label: 'Password (min. 8 characters)', type: 'password', value: newPassword, setter: setNewPassword, placeholder: '••••••••' },
          ].map(({ label, type, value, setter, placeholder }) => (
            <div key={label}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>{label}</label>
              <input
                type={type}
                required
                minLength={type === 'password' ? 8 : undefined}
                value={value}
                placeholder={placeholder}
                onChange={(e) => setter(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.6rem 0.75rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          ))}

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>Role</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              style={{ width: '100%', padding: '0.6rem 0.75rem', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            >
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={creating} icon={<UserPlus size={14} />}>
              Create User
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
  ShieldCheck,
  Layers,
  Users,
  Clock,
  KeyRound,
  Plus,
  Edit2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  LogOut,
  Eye,
  EyeOff,
  ExternalLink,
  Search,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Modal } from '../ui/Modal';
import { ForgotPasswordOtpPanel } from '../auth/ForgotPasswordOtpPanel';

const LICENSING_BASE =
  (import.meta.env.VITE_LICENSING_API_URL as string | undefined) ||
  (typeof window !== 'undefined' && window.location.hostname === '127.0.0.1'
    ? 'http://127.0.0.1:6060'
    : 'http://localhost:6060');

const adminLicensingClient = axios.create({
  baseURL: `${LICENSING_BASE.replace(/\/$/, '')}/api`,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

adminLicensingClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('biz_admin_access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let adminRefreshPromise: Promise<string | null> | null = null;

async function refreshTabAdminToken(): Promise<string | null> {
  const refreshToken = sessionStorage.getItem('biz_admin_refresh_token');
  if (!refreshToken) return null;
  if (!adminRefreshPromise) {
    adminRefreshPromise = axios
      .post(`${LICENSING_BASE.replace(/\/$/, '')}/api/auth/refresh`, { refreshToken }, { headers: { 'Content-Type': 'application/json' } })
      .then((res) => {
        const tokens = res.data?.data;
        if (tokens?.accessToken) {
          sessionStorage.setItem('biz_admin_access_token', tokens.accessToken);
          if (tokens.refreshToken) {
            sessionStorage.setItem('biz_admin_refresh_token', tokens.refreshToken);
          }
          return tokens.accessToken as string;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        adminRefreshPromise = null;
      });
  }
  return adminRefreshPromise;
}

adminLicensingClient.interceptors.response.use(
  (r) => r,
  async (err) => {
    const original = err?.config as any;
    if (err?.response?.status === 401 && original && !original._retry) {
      original._retry = true;
      const newToken = await refreshTabAdminToken();
      if (newToken) {
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${newToken}`;
        return adminLicensingClient.request(original);
      }
    }
    return Promise.reject(err);
  }
);

type SubTab = 'approvals' | 'plans' | 'customers' | 'trials_licenses';

interface PlanFormState {
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number;
  maxInvoices: number;
  unlimitedInvoices: boolean;
  maxDevices: number;
  advancedReports: boolean;
  customTemplates: boolean;
  multipleUsers: boolean;
}

const DEFAULT_PLAN_FORM: PlanFormState = {
  code: '',
  name: '',
  description: '',
  monthlyPrice: 999,
  annualPrice: 9990,
  maxInvoices: 500,
  unlimitedInvoices: false,
  maxDevices: 2,
  advancedReports: true,
  customTemplates: true,
  multipleUsers: false,
};

interface LicensingAdminTabProps {
  defaultEmail?: string;
}

export const LicensingAdminTab: React.FC<LicensingAdminTabProps> = ({ defaultEmail = '' }) => {
  const [adminUser, setAdminUser] = useState<{ name: string; email: string; role: string } | null>(() => {
    try {
      const raw = sessionStorage.getItem('biz_admin_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('biz_forgot_view:super_admin_licensing') === '1';
    } catch {
      return false;
    }
  });

  const [subTab, setSubTab] = useState<SubTab>('approvals');
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const [overview, setOverview] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [trials, setTrials] = useState<any[]>([]);
  const [licenses, setLicenses] = useState<any[]>([]);

  // Plan Create / Edit Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState<PlanFormState>(DEFAULT_PLAN_FORM);
  const [savingPlan, setSavingPlan] = useState(false);

  // Direct Customer Plan Approval Modal
  const [grantModalCustomer, setGrantModalCustomer] = useState<any | null>(null);
  const [grantPlanCode, setGrantPlanCode] = useState('pro');
  const [grantInterval, setGrantInterval] = useState<'month' | 'year'>('month');
  const [grantDays, setGrantDays] = useState<number>(30);
  const [grantReason, setGrantReason] = useState('Approved by Super Admin');
  const [granting, setGranting] = useState(false);

  const loadAll = useCallback(async (silent = false) => {
    if (!adminUser) return;
    if (!silent) setLoading(true);
    try {
      const [ov, st, pl, cu, sb, tr, lc] = await Promise.all([
        adminLicensingClient.get('/admin/overview'),
        adminLicensingClient.get('/admin/settings'),
        adminLicensingClient.get('/admin/plans'),
        adminLicensingClient.get('/admin/customers', { params: { search: search || undefined, limit: 100 } }),
        adminLicensingClient.get('/admin/subscriptions', { params: { limit: 100 } }),
        adminLicensingClient.get('/admin/trials', { params: { limit: 100 } }),
        adminLicensingClient.get('/admin/licenses', { params: { limit: 100 } }),
      ]);
      setOverview(ov.data.data);
      setSettings(st.data.data);
      setPlans(pl.data.data || []);
      setCustomers(cu.data.data || []);
      setSubscriptions(sb.data.data || []);
      setTrials(tr.data.data || []);
      setLicenses(lc.data.data || []);
    } catch (err: any) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        sessionStorage.removeItem('biz_admin_access_token');
        sessionStorage.removeItem('biz_admin_refresh_token');
        sessionStorage.removeItem('biz_admin_user');
        setAdminUser(null);
      }
      if (!silent) {
        toast.error(err?.response?.data?.message || 'Failed to load licensing control plane');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [adminUser, search]);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  // Live auto-refresh on focus/visibility & 8s background poll so Desktop plan requests appear immediately
  useEffect(() => {
    if (!adminUser) return;
    const syncSilent = () => {
      void loadAll(true);
    };
    const onFocus = () => syncSilent();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncSilent();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(syncSilent, 8000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [adminUser, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await adminLicensingClient.post('/auth/login', {
        email: email.trim(),
        password,
      });
      const { customer, accessToken, refreshToken } = res.data.data;
      if (customer.role !== 'admin' && customer.role !== 'super_admin') {
        const msg = 'Super Admin or Licensing Admin role required.';
        setLoginError(msg);
        toast.error(msg);
        return;
      }
      sessionStorage.setItem('biz_admin_access_token', accessToken);
      if (refreshToken) sessionStorage.setItem('biz_admin_refresh_token', refreshToken);
      sessionStorage.setItem('biz_admin_user', JSON.stringify(customer));
      setAdminUser(customer);
      setPassword('');
      toast.success(`Signed into Licensing Control Plane (${customer.role})`);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        (err?.message ? `Unable to reach licensing server (${err.message})` : 'Unable to sign in to licensing server');
      setLoginError(msg);
      toast.error(msg);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('biz_admin_access_token');
    sessionStorage.removeItem('biz_admin_refresh_token');
    sessionStorage.removeItem('biz_admin_user');
    setAdminUser(null);
  };

  const openCreatePlan = () => {
    setEditingPlanId(null);
    setPlanForm(DEFAULT_PLAN_FORM);
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: any) => {
    setEditingPlanId(p._id);
    setPlanForm({
      code: p.code,
      name: p.name,
      description: p.description || '',
      monthlyPrice: Number(p.monthlyPrice ?? 0),
      annualPrice: Number(p.annualPrice ?? 0),
      maxInvoices: p.features?.maxInvoices === -1 ? 500 : Number(p.features?.maxInvoices ?? 100),
      unlimitedInvoices: p.features?.maxInvoices === -1,
      maxDevices: Number(p.features?.maxDevices ?? 1),
      advancedReports: Boolean(p.features?.advancedReports),
      customTemplates: Boolean(p.features?.customTemplates),
      multipleUsers: Boolean(p.features?.multipleUsers),
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    const features = {
      maxInvoices: planForm.unlimitedInvoices ? -1 : Number(planForm.maxInvoices),
      advancedReports: planForm.advancedReports,
      customTemplates: planForm.customTemplates,
      multipleUsers: planForm.multipleUsers,
      maxDevices: Number(planForm.maxDevices) || 1,
    };
    try {
      if (editingPlanId) {
        await adminLicensingClient.patch(`/admin/plans/${editingPlanId}`, {
          name: planForm.name.trim(),
          description: planForm.description.trim() || `${planForm.name.trim()} plan`,
          monthlyPrice: Number(planForm.monthlyPrice),
          annualPrice: Number(planForm.annualPrice),
          features,
          reason: `Updated plan ${planForm.code}`,
        });
        toast.success(`Updated plan "${planForm.name}"`);
      } else {
        await adminLicensingClient.post('/admin/plans', {
          code: planForm.code.trim().toLowerCase(),
          name: planForm.name.trim(),
          description: planForm.description.trim() || `${planForm.name.trim()} subscription plan`,
          monthlyPrice: Number(planForm.monthlyPrice),
          annualPrice: Number(planForm.annualPrice),
          currency: 'INR',
          billingInterval: 'month',
          features,
          isActive: true,
          reason: `Created plan ${planForm.code.trim().toLowerCase()}`,
        });
        toast.success(`Created plan "${planForm.name}"`);
      }
      setPlanModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save plan');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleGrantPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantModalCustomer) return;
    setGranting(true);
    try {
      const res = await adminLicensingClient.post(`/admin/customers/${grantModalCustomer._id}/approve-plan`, {
        planCode: grantPlanCode,
        billingInterval: grantInterval,
        durationDays: grantDays,
        reason: grantReason.trim() || `Approved ${grantPlanCode} plan`,
      });
      const count = res.data?.data?.issuedLicensesCount ?? 0;
      toast.success(`Approved ${grantPlanCode.toUpperCase()} for ${grantModalCustomer.email}`, {
        description:
          count > 0
            ? `${count} active device license(s) signed & issued.`
            : 'Plan active & customer verified. Desktop will auto-download on Sign In or Sync Status.',
      });
      setGrantModalCustomer(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to approve customer plan');
    } finally {
      setGranting(false);
    }
  };

  if (!adminUser) {
    return (
      <div
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.5rem',
          maxWidth: '460px',
          margin: '0 auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
          <ShieldCheck size={22} color="#7c3aed" />
          <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>Super Admin Licensing Sign-In</h2>
        </div>
        <p style={{ margin: '0 0 1rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          Sign in with your Vendor Super Admin licensing account ({LICENSING_BASE}) to create subscription plans, toggle Razorpay, and approve customer licenses.
        </p>

        {forgotMode ? (
          <ForgotPasswordOtpPanel
            scope="super_admin_licensing"
            title="Reset Super Admin Password"
            subtitle="Verify the 6-digit OTP sent via admin mail swalimohd048@gmail.com. Timer persists in session."
            defaultEmail={email || defaultEmail || 'swalimohd048@gmail.com'}
            emailPlaceholder="swalimohd048@gmail.com"
            onRequestOtp={async (targetEmail) => {
              const res = await adminLicensingClient.post('/auth/forgot-password', { email: targetEmail });
              return res.data.data;
            }}
            onVerifyOtp={async (targetEmail, otp) => {
              const res = await adminLicensingClient.post('/auth/verify-reset-otp', {
                email: targetEmail,
                otp,
              });
              return res.data.data;
            }}
            onResetPassword={async (payload) => {
              const res = await adminLicensingClient.post('/auth/reset-password', payload);
              return res.data.data;
            }}
            onBackToSignIn={() => {
              sessionStorage.removeItem('biz_forgot_view:super_admin_licensing');
              setForgotMode(false);
            }}
            onSuccess={(resetEmail) => {
              setEmail(resetEmail);
              setPassword('');
              setLoginError(null);
            }}
          />
        ) : (
        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {loginError && (
            <div
              style={{
                padding: '0.6rem 0.75rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#f87171',
                fontSize: '0.82rem',
              }}
            >
              {loginError}
            </div>
          )}
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Super Admin Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="swalimohd048@gmail.com"
              style={{
                width: '100%',
                marginTop: '0.3rem',
                padding: '0.6rem 0.75rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-medium)',
                background: 'var(--bg-app)',
                color: 'var(--text-primary)',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Password</label>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem('biz_forgot_view:super_admin_licensing', '1');
                  setForgotMode(true);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--primary-400, #818cf8)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                Forgot password?
              </button>
            </div>
            <div style={{ position: 'relative', marginTop: '0.3rem' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                style={{
                  width: '100%',
                  padding: '0.6rem 2.4rem 0.6rem 0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  boxSizing: 'border-box',
                }}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: '0.6rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'inline-flex',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <Button type="submit" variant="primary" isLoading={loggingIn} icon={<ShieldCheck size={15} />}>
            Connect Licensing Control Plane
          </Button>
        </form>
        )}
      </div>
    );
  }

  const pendingApprovals = subscriptions.filter((s) => s.status === 'pending_approval');
  const activePlansForGrant = plans.filter((p) => p.code !== 'trial' && p.isActive);

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.55rem 0.75rem',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-medium)',
    background: 'var(--bg-app)',
    color: 'var(--text-primary)',
    fontSize: '0.84rem',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Top Status & Razorpay Toggle Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          padding: '0.9rem 1.15rem',
          background: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.95rem' }}>Vendor Licensing Control Plane</strong>
            <Badge variant="info">{adminUser.role}</Badge>
            <Badge variant={settings?.razorpayEnabled ? 'success' : 'warning'}>
              {settings?.razorpayEnabled ? 'Razorpay: ACTIVE' : 'Mode: Admin Approval Only'}
            </Badge>
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Connected as {adminUser.email} · {overview ? `${overview.totalCustomers} customers · ${overview.activeSubscriptions} active subs · ${pendingApprovals.length} pending approval(s)` : ''}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {settings && (
            <Button
              variant={settings.razorpayEnabled ? 'danger' : 'secondary'}
              size="sm"
              onClick={async () => {
                const next = !settings.razorpayEnabled;
                await adminLicensingClient.patch('/admin/settings', {
                  razorpayEnabled: next,
                  reason: next ? 'Enabled Razorpay online checkout' : 'Switched to manual admin plan approval',
                });
                toast.success(`Razorpay is now ${next ? 'ACTIVE' : 'INACTIVE (Admin Approval Mode)'}`);
                await loadAll();
              }}
            >
              {settings.razorpayEnabled ? 'Deactivate Razorpay' : 'Activate Razorpay'}
            </Button>
          )}
          <Button variant="secondary" size="sm" icon={<RefreshCw size={13} />} isLoading={loading} onClick={() => loadAll(false)}>
            Sync
          </Button>
          <a
            href="http://localhost:5174/"
            target="_blank"
            rel="noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.78rem',
              padding: '0.4rem 0.65rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-medium)',
              color: 'var(--text-secondary)',
              textDecoration: 'none',
            }}
          >
            <ExternalLink size={13} /> Standalone Portal
          </a>
          <Button variant="secondary" size="sm" icon={<LogOut size={13} />} onClick={handleLogout}>
            Sign Out
          </Button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
        {([
          ['approvals', `Approvals Queue (${pendingApprovals.length})`, ShieldCheck],
          ['plans', `Subscription Plans (${plans.length})`, Layers],
          ['customers', `Customers & Grant Plan (${customers.length})`, Users],
          ['trials_licenses', `Trials & Licenses (${licenses.length})`, KeyRound],
        ] as Array<[SubTab, string, React.FC<any>]>).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0.45rem 0.85rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-medium)',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              background: subTab === id ? 'var(--primary-600)' : 'var(--bg-card)',
              color: subTab === id ? '#fff' : 'var(--text-secondary)',
            }}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {/* 1. Approvals Queue & All Subscriptions */}
      {subTab === 'approvals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '1rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.96rem' }}>Pending Plan Approval Requests ({pendingApprovals.length})</h3>
            {pendingApprovals.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                No pending plan approval requests right now. You can also assign & approve a plan directly from the <strong>Customers</strong> tab.
              </p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                      <th style={{ padding: '0.5rem' }}>Customer</th>
                      <th style={{ padding: '0.5rem' }}>Requested Plan</th>
                      <th style={{ padding: '0.5rem' }}>Notes / Ref</th>
                      <th style={{ padding: '0.5rem' }}>Requested At</th>
                      <th style={{ padding: '0.5rem', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingApprovals.map((s) => (
                      <tr key={s._id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '0.55rem 0.5rem' }}>{s.customerId?.email || String(s.customerId)}</td>
                        <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700 }}>
                          {s.planId?.name || String(s.planId)} ({s.billingInterval})
                        </td>
                        <td style={{ padding: '0.55rem 0.5rem', color: 'var(--text-muted)' }}>{s.requestNotes || '—'}</td>
                        <td style={{ padding: '0.55rem 0.5rem' }}>{new Date(s.createdAt).toLocaleString()}</td>
                        <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                          <Button
                            size="sm"
                            variant="primary"
                            icon={<CheckCircle2 size={13} />}
                            onClick={async () => {
                              await adminLicensingClient.post(`/admin/subscriptions/${s._id}/approve`, {
                                reason: 'Approved by Super Admin',
                              });
                              toast.success('Plan approved & signed device licenses issued!');
                              await loadAll();
                            }}
                          >
                            Approve & Issue License
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            icon={<XCircle size={13} />}
                            onClick={async () => {
                              await adminLicensingClient.post(`/admin/subscriptions/${s._id}/reject`, {
                                reason: 'Declined by administrator',
                              });
                              toast.info('Request rejected');
                              await loadAll();
                            }}
                          >
                            Reject
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '1rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.96rem' }}>All Subscriptions ({subscriptions.length})</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                    <th style={{ padding: '0.5rem' }}>Customer</th>
                    <th style={{ padding: '0.5rem' }}>Plan</th>
                    <th style={{ padding: '0.5rem' }}>Status</th>
                    <th style={{ padding: '0.5rem' }}>Valid Until</th>
                    <th style={{ padding: '0.5rem', textAlign: 'right' }}>Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {subscriptions.map((s) => (
                    <tr key={s._id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.5rem' }}>{s.customerId?.email || String(s.customerId)}</td>
                      <td style={{ padding: '0.5rem' }}>{s.planId?.name || String(s.planId)} ({s.billingInterval})</td>
                      <td style={{ padding: '0.5rem' }}>
                        <Badge variant={s.status === 'active' ? 'success' : s.status === 'pending_approval' ? 'warning' : 'neutral'}>
                          {s.status}
                        </Badge>
                      </td>
                      <td style={{ padding: '0.5rem' }}>{new Date(s.paidThroughAt).toLocaleDateString()}</td>
                      <td style={{ padding: '0.5rem', textAlign: 'right' }}>
                        {s.status === 'active' ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={async () => {
                              await adminLicensingClient.post(`/admin/subscriptions/${s._id}/manage`, {
                                action: 'suspend',
                                reason: 'Suspended by Super Admin',
                              });
                              toast.warning('Subscription suspended');
                              await loadAll();
                            }}
                          >
                            Suspend
                          </Button>
                        ) : s.status !== 'pending_approval' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              await adminLicensingClient.post(`/admin/subscriptions/${s._id}/manage`, {
                                action: 'reactivate',
                                reason: 'Reactivated by Super Admin',
                              });
                              toast.success('Subscription reactivated');
                              await loadAll();
                            }}
                          >
                            Reactivate
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. Plans Management */}
      {subTab === 'plans' && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Licensing Plans Catalog</h3>
              <p style={{ margin: '0.15rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Create custom plans, edit pricing & limits, or toggle plan availability.
              </p>
            </div>
            <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={openCreatePlan}>
              Create New Plan
            </Button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                  <th style={{ padding: '0.5rem' }}>Code</th>
                  <th style={{ padding: '0.5rem' }}>Name</th>
                  <th style={{ padding: '0.5rem' }}>Monthly / Annual</th>
                  <th style={{ padding: '0.5rem' }}>Invoices / Devices</th>
                  <th style={{ padding: '0.5rem' }}>Features</th>
                  <th style={{ padding: '0.5rem' }}>Status</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p._id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '0.55rem 0.5rem', fontFamily: 'monospace', fontWeight: 700 }}>{p.code}</td>
                    <td style={{ padding: '0.55rem 0.5rem', fontWeight: 600 }}>{p.name} (v{p.version})</td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>₹{p.monthlyPrice} / ₹{p.annualPrice}</td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>
                      {p.features?.maxInvoices === -1 ? 'Unlimited' : p.features?.maxInvoices} inv · {p.features?.maxDevices} dev
                    </td>
                    <td style={{ padding: '0.55rem 0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {[
                        p.features?.advancedReports ? 'Reports' : null,
                        p.features?.customTemplates ? 'Templates' : null,
                        p.features?.multipleUsers ? 'Multi-User' : null,
                      ]
                        .filter(Boolean)
                        .join(', ') || 'Basic'}
                    </td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>
                      <Badge variant={p.isActive ? 'success' : 'neutral'}>{p.isActive ? 'Active' : 'Disabled'}</Badge>
                    </td>
                    <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                      <Button size="sm" variant="secondary" icon={<Edit2 size={12} />} onClick={() => openEditPlan(p)}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          await adminLicensingClient.patch(`/admin/plans/${p._id}`, {
                            isActive: !p.isActive,
                            reason: !p.isActive ? 'Enabled plan' : 'Disabled plan',
                          });
                          toast.success(`Plan ${p.name} ${!p.isActive ? 'enabled' : 'disabled'}`);
                          await loadAll();
                        }}
                      >
                        {p.isActive ? 'Disable' : 'Enable'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Customers & Grant Plan */}
      {subTab === 'customers' && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Registered Licensing Customers</h3>
            <div style={{ position: 'relative', minWidth: '260px' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer email or name..."
                style={{ ...inputStyle, paddingLeft: '2rem' }}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                  <th style={{ padding: '0.5rem' }}>Name</th>
                  <th style={{ padding: '0.5rem' }}>Email</th>
                  <th style={{ padding: '0.5rem' }}>Role</th>
                  <th style={{ padding: '0.5rem' }}>Verified</th>
                  <th style={{ padding: '0.5rem' }}>Status</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c._id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '0.55rem 0.5rem', fontWeight: 600 }}>{c.name}</td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>{c.email}</td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>{c.role}</td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>{c.emailVerified ? 'Yes' : 'No'}</td>
                    <td style={{ padding: '0.55rem 0.5rem' }}>
                      <Badge variant={c.accountStatus === 'active' ? 'success' : 'danger'}>{c.accountStatus}</Badge>
                    </td>
                    <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                      {(!c.emailVerified || c.accountStatus === 'pending_verification') && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await adminLicensingClient.post(`/admin/customers/${c._id}/verify`, {
                              reason: 'Verified by Super Admin',
                            });
                            toast.success(`Verified ${c.email}`);
                            await loadAll();
                          }}
                        >
                          Verify
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setGrantModalCustomer(c);
                          setGrantPlanCode(activePlansForGrant[0]?.code || 'pro');
                          setGrantInterval('month');
                          setGrantDays(30);
                          setGrantReason('Approved by Super Admin');
                        }}
                      >
                        Approve / Grant Plan
                      </Button>
                      <Button
                        size="sm"
                        variant={c.accountStatus === 'suspended' ? 'secondary' : 'danger'}
                        onClick={async () => {
                          const next = c.accountStatus === 'suspended' ? 'active' : 'suspended';
                          await adminLicensingClient.patch(`/admin/customers/${c._id}/status`, {
                            accountStatus: next,
                            reason: `Account marked ${next} by Super Admin`,
                          });
                          toast.success(`Customer marked ${next}`);
                          await loadAll();
                        }}
                      >
                        {c.accountStatus === 'suspended' ? 'Restore' : 'Suspend'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Trials & Issued Licenses */}
      {subTab === 'trials_licenses' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '1rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Clock size={16} /> Active &amp; Past Trials ({trials.length})
            </h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                    <th style={{ padding: '0.5rem' }}>Customer</th>
                    <th style={{ padding: '0.5rem' }}>Status</th>
                    <th style={{ padding: '0.5rem' }}>Expires At</th>
                    <th style={{ padding: '0.5rem' }}>Duration</th>
                    <th style={{ padding: '0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {trials.map((t) => (
                    <tr key={t._id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.5rem' }}>{t.customerId?.email || String(t.customerId)}</td>
                      <td style={{ padding: '0.5rem' }}>{t.status}</td>
                      <td style={{ padding: '0.5rem' }}>{new Date(t.expiresAt).toLocaleString()}</td>
                      <td style={{ padding: '0.5rem' }}>{t.durationDays}d</td>
                      <td style={{ padding: '0.5rem', textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await adminLicensingClient.patch(`/admin/trials/${t._id}/extend`, {
                              extraDays: 7,
                              reason: 'Extended trial by 7 days',
                            });
                            toast.success('Trial extended +7 days');
                            await loadAll();
                          }}
                        >
                          +7 Days
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await adminLicensingClient.post(`/admin/trials/${t._id}/revoke`, {
                              reason: 'Revoked by Super Admin',
                            });
                            toast.info('Trial revoked');
                            await loadAll();
                          }}
                        >
                          Revoke
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '1rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <KeyRound size={16} /> Issued Ed25519 Device Licenses ({licenses.length})
            </h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                    <th style={{ padding: '0.5rem' }}>License ID</th>
                    <th style={{ padding: '0.5rem' }}>Customer</th>
                    <th style={{ padding: '0.5rem' }}>Plan</th>
                    <th style={{ padding: '0.5rem' }}>Expires</th>
                    <th style={{ padding: '0.5rem' }}>Status</th>
                    <th style={{ padding: '0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {licenses.map((l) => (
                    <tr key={l._id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.5rem', fontFamily: 'monospace', fontSize: '0.75rem' }}>{l.licenseId}</td>
                      <td style={{ padding: '0.5rem' }}>{l.customerId?.email || String(l.customerId)}</td>
                      <td style={{ padding: '0.5rem' }}>{l.planId?.code || '—'}</td>
                      <td style={{ padding: '0.5rem' }}>{new Date(l.expiresAt).toLocaleDateString()}</td>
                      <td style={{ padding: '0.5rem' }}>
                        <Badge variant={l.revocationStatus === 'active' ? 'success' : 'danger'}>{l.revocationStatus}</Badge>
                      </td>
                      <td style={{ padding: '0.5rem', textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await adminLicensingClient.post(`/admin/licenses/${l._id}/renew`, {
                              extendDays: 30,
                              reason: 'Renewed +30 days by Super Admin',
                            });
                            toast.success('Replacement signed license issued (+30 days)');
                            await loadAll();
                          }}
                        >
                          Renew +30d
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await adminLicensingClient.post(`/admin/licenses/${l._id}/revoke`, {
                              reason: 'Revoked by Super Admin',
                            });
                            toast.warning('License revoked');
                            await loadAll();
                          }}
                        >
                          Revoke
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Plan Create / Edit Modal */}
      <Modal
        isOpen={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={editingPlanId ? 'Edit Subscription Plan' : 'Create Subscription Plan'}
        maxWidth="540px"
      >
        <form onSubmit={handleSavePlan} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Plan Code (slug)</label>
              <input
                required
                disabled={Boolean(editingPlanId)}
                value={planForm.code}
                onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
                placeholder="e.g. enterprise"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Display Name</label>
              <input
                required
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                placeholder="e.g. Enterprise"
                style={inputStyle}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Description</label>
            <input
              required
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
              placeholder="Summary of features included in this plan"
              style={inputStyle}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Monthly Price (INR)</label>
              <input
                type="number"
                min={0}
                required
                value={planForm.monthlyPrice}
                onChange={(e) => setPlanForm({ ...planForm, monthlyPrice: Number(e.target.value) })}
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Annual Price (INR)</label>
              <input
                type="number"
                min={0}
                required
                value={planForm.annualPrice}
                onChange={(e) => setPlanForm({ ...planForm, annualPrice: Number(e.target.value) })}
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Max Devices</label>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={planForm.maxDevices}
                onChange={(e) => setPlanForm({ ...planForm, maxDevices: Number(e.target.value) })}
                style={inputStyle}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={planForm.unlimitedInvoices}
                onChange={(e) => setPlanForm({ ...planForm, unlimitedInvoices: e.target.checked })}
              />
              Unlimited Invoices
            </label>
            {!planForm.unlimitedInvoices && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
                Max Invoices:
                <input
                  type="number"
                  min={1}
                  value={planForm.maxInvoices}
                  onChange={(e) => setPlanForm({ ...planForm, maxInvoices: Number(e.target.value) })}
                  style={{ ...inputStyle, width: '110px' }}
                />
              </label>
            )}
          </div>

          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <input
                type="checkbox"
                checked={planForm.advancedReports}
                onChange={(e) => setPlanForm({ ...planForm, advancedReports: e.target.checked })}
              />
              Advanced Reports
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <input
                type="checkbox"
                checked={planForm.customTemplates}
                onChange={(e) => setPlanForm({ ...planForm, customTemplates: e.target.checked })}
              />
              Custom Invoice Templates
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <input
                type="checkbox"
                checked={planForm.multipleUsers}
                onChange={(e) => setPlanForm({ ...planForm, multipleUsers: e.target.checked })}
              />
              Multi-User Access
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
            <Button type="button" variant="secondary" onClick={() => setPlanModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={savingPlan}>
              {editingPlanId ? 'Save Plan Changes' : 'Create Plan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Approve / Grant Plan Modal */}
      <Modal
        isOpen={Boolean(grantModalCustomer)}
        onClose={() => setGrantModalCustomer(null)}
        title={`Approve Plan for ${grantModalCustomer?.name || ''}`}
        maxWidth="460px"
      >
        <form onSubmit={handleGrantPlan} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Customer: <strong>{grantModalCustomer?.email}</strong>. Approving activates the subscription and signs licenses for all active customer devices.
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Select Plan</label>
            <select
              value={grantPlanCode}
              onChange={(e) => setGrantPlanCode(e.target.value)}
              style={inputStyle}
            >
              {activePlansForGrant.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} ({p.code}) — ₹{p.monthlyPrice}/mo · ₹{p.annualPrice}/yr
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Billing Interval</label>
              <select
                value={grantInterval}
                onChange={(e) => {
                  const next = e.target.value as 'month' | 'year';
                  setGrantInterval(next);
                  setGrantDays(next === 'year' ? 365 : 30);
                }}
                style={inputStyle}
              >
                <option value="month">Monthly</option>
                <option value="year">Annual</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>License Duration (Days)</label>
              <input
                type="number"
                min={1}
                max={3650}
                value={grantDays}
                onChange={(e) => setGrantDays(Number(e.target.value))}
                style={inputStyle}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Approval Reason / Reference</label>
            <input
              required
              minLength={3}
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
              style={inputStyle}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <Button type="button" variant="secondary" onClick={() => setGrantModalCustomer(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={granting} icon={<CheckCircle2 size={14} />}>
              Approve &amp; Issue License
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};


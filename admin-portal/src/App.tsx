import React, { useEffect, useState, useCallback } from 'react';
import { toast } from 'sonner';
import {
  ShieldCheck, Users, Layers, Clock, Laptop, KeyRound,
  CreditCard, Activity, RefreshCw, LogOut, Search, TrendingUp,
  Eye, EyeOff, Mail, ArrowLeft
} from 'lucide-react';
import { licensingAdminClient } from './api';
import { useOtpSessionTimer } from './useOtpSessionTimer';

type Tab =
  | 'overview'
  | 'customers'
  | 'plans'
  | 'trials'
  | 'devices'
  | 'licenses'
  | 'subscriptions'
  | 'payments'
  | 'audit';

export function App() {
  const [adminUser, setAdminUser] = useState<{ name: string; email: string; role: string } | null>(() => {
    const raw = sessionStorage.getItem('biz_admin_user');
    return raw ? JSON.parse(raw) : null;
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);

  const [forgotMode, setForgotMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('biz_forgot_view:admin_portal') === '1';
    } catch {
      return false;
    }
  });
  const [otpInput, setOtpInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const otpTimer = useOtpSessionTimer('admin_portal', 'swalimohd048@gmail.com');

  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [plans, setPlans] = useState<any[]>([]);
  const [trials, setTrials] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const [newPlan, setNewPlan] = useState({
    code: '',
    name: '',
    description: '',
    monthlyPrice: 499,
    annualPrice: 4990,
    maxInvoices: 250,
    unlimitedInvoices: false,
    advancedReports: false,
    customTemplates: false,
    multipleUsers: false,
    maxDevices: 2,
  });
  const [grantCustomer, setGrantCustomer] = useState<any | null>(null);
  const [grantPlanCode, setGrantPlanCode] = useState('pro');
  const [grantInterval, setGrantInterval] = useState<'month' | 'year'>('month');
  const [grantDays, setGrantDays] = useState(30);
  const [grantReason, setGrantReason] = useState('Approved by Super Admin');

  const [actionModal, setActionModal] = useState<{
    title: string;
    subtitle?: string;
    reasonLabel: string;
    reasonPlaceholder: string;
    reasonValue: string;
    confirmLabel: string;
    variant: 'primary' | 'danger' | 'neutral';
    numberInput?: { label: string; value: number; min: number; max: number };
    requireReason?: boolean;
    onConfirm: (reason: string, numberValue?: number) => Promise<void>;
  } | null>(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!adminUser) return;
    if (!silent) setLoading(true);
    try {
      const [ov, cu, pl, tr, st, dv, lc, sb, py, au] = await Promise.all([
        licensingAdminClient.get('/admin/overview'),
        licensingAdminClient.get('/admin/customers', { params: { search: customerSearch || undefined, limit: 100 } }),
        licensingAdminClient.get('/admin/plans'),
        licensingAdminClient.get('/admin/trials', { params: { limit: 100 } }),
        licensingAdminClient.get('/admin/settings'),
        licensingAdminClient.get('/admin/devices', { params: { limit: 100 } }),
        licensingAdminClient.get('/admin/licenses', { params: { limit: 100 } }),
        licensingAdminClient.get('/admin/subscriptions', { params: { limit: 100 } }),
        licensingAdminClient.get('/admin/payments', { params: { limit: 100 } }),
        licensingAdminClient.get('/admin/audit-logs', { params: { limit: 100 } }),
      ]);
      setOverview(ov.data.data);
      setCustomers(cu.data.data || []);
      setPlans(pl.data.data || []);
      setTrials(tr.data.data || []);
      setSettings(st.data.data);
      setDevices(dv.data.data || []);
      setLicenses(lc.data.data || []);
      setSubscriptions(sb.data.data || []);
      setPayments(py.data.data || []);
      setAuditLogs(au.data.data || []);
    } catch (err: any) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        sessionStorage.removeItem('biz_admin_access_token');
        sessionStorage.removeItem('biz_admin_refresh_token');
        sessionStorage.removeItem('biz_admin_user');
        setAdminUser(null);
      }
      if (!silent) {
        toast.error(err?.response?.data?.message || 'Failed to load licensing dashboard');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [adminUser, customerSearch]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Live auto-refresh on focus/visibility & 8s background poll so Desktop plan requests appear immediately
  useEffect(() => {
    if (!adminUser) return;
    const syncSilent = () => {
      void loadData(true);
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
  }, [adminUser, loadData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    try {
      const res = await licensingAdminClient.post('/auth/login', { email, password });
      const { customer, accessToken, refreshToken } = res.data.data;
      if (customer.role !== 'admin' && customer.role !== 'super_admin') {
        toast.error('Access denied: administrator role required');
        return;
      }
      sessionStorage.setItem('biz_admin_access_token', accessToken);
      if (refreshToken) sessionStorage.setItem('biz_admin_refresh_token', refreshToken);
      sessionStorage.setItem('biz_admin_user', JSON.stringify(customer));
      setAdminUser(customer);
      toast.success('Signed into Vendor Licensing Portal');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Invalid credentials');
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

  if (!adminUser) {
    const handleAdminRequestOtp = async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      setResetBusy(true);
      try {
        const res = await licensingAdminClient.post('/auth/forgot-password', {
          email: otpTimer.email.trim().toLowerCase(),
        });
        const data = res.data.data;
        otpTimer.startOrSyncSession(data);
        toast.success(
          data.alreadyActive
            ? 'Active OTP timer restored from session'
            : data.deliveryMode === 'smtp'
            ? `6-digit OTP sent to ${data.email}`
            : '6-digit OTP generated for verification'
        );
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Unable to send OTP');
      } finally {
        setResetBusy(false);
      }
    };

    const handleAdminVerifyOtp = async (e: React.FormEvent) => {
      e.preventDefault();
      setResetBusy(true);
      try {
        const res = await licensingAdminClient.post('/auth/verify-reset-otp', {
          email: otpTimer.email.trim().toLowerCase(),
          otp: otpInput.trim(),
        });
        const data = res.data.data;
        otpTimer.markOtpVerified(data.email, data.resetToken, data.expiresAt);
        toast.success('OTP verified! Enter your new admin password.');
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Invalid or expired OTP');
      } finally {
        setResetBusy(false);
      }
    };

    const handleAdminResetPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      if (newPassword.length < 8) {
        toast.error('Password must be at least 8 characters');
        return;
      }
      if (newPassword !== confirmNewPassword) {
        toast.error('Passwords do not match');
        return;
      }
      setResetBusy(true);
      try {
        const targetEmail = otpTimer.email.trim().toLowerCase();
        await licensingAdminClient.post('/auth/reset-password', {
          email: targetEmail,
          resetToken: otpTimer.currentEntry?.resetToken,
          otp: otpTimer.currentEntry?.resetToken ? undefined : otpInput.trim(),
          newPassword,
        });
        otpTimer.clearEmailSession(targetEmail);
        sessionStorage.removeItem('biz_forgot_view:admin_portal');
        setEmail(targetEmail);
        setPassword('');
        setOtpInput('');
        setNewPassword('');
        setConfirmNewPassword('');
        setForgotMode(false);
        toast.success('Admin password updated! Please sign in.');
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Failed to reset password');
      } finally {
        setResetBusy(false);
      }
    };

    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
        {forgotMode ? (
          <div className="card" style={{ width: '100%', maxWidth: 430, display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <KeyRound size={20} color="#dc2626" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Reset Admin Password</h2>
            </div>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              OTP verification via admin mail (<code>swalimohd048@gmail.com</code>). Session timer persists across reloads.
            </p>

            {otpTimer.currentEntry && (otpTimer.step === 'verify' || otpTimer.step === 'reset') && (
              <div style={{ padding: '0.6rem 0.75rem', borderRadius: 6, background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.3)', fontSize: '0.78rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    <Clock size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    {otpTimer.expirySecondsLeft > 0 ? `Expires in ${otpTimer.formattedExpiry}` : 'OTP expired'}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>Session locked</span>
                </div>
                {otpTimer.currentEntry.devOtp && (
                  <div style={{ marginTop: 4, color: '#fbbf24' }}>
                    Dev Preview OTP (SMTP password empty): <strong>{otpTimer.currentEntry.devOtp}</strong>
                  </div>
                )}
              </div>
            )}

            {otpTimer.step === 'request' && (
              <form onSubmit={handleAdminRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <input
                  type="email"
                  placeholder="swalimohd048@gmail.com"
                  value={otpTimer.email}
                  onChange={(e) => otpTimer.setEmail(e.target.value)}
                  required
                  style={{ padding: '0.6rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff' }}
                />
                <button type="submit" className="btn btn-primary" disabled={resetBusy}>
                  <Mail size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  {resetBusy ? 'Sending OTP…' : 'Send 6-Digit OTP'}
                </button>
              </form>
            )}

            {otpTimer.step === 'verify' && (
              <form onSubmit={handleAdminVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Code sent for <strong>{otpTimer.email}</strong>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit OTP"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  style={{ padding: '0.6rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff', textAlign: 'center', letterSpacing: '0.35rem', fontSize: '1.1rem', fontWeight: 700 }}
                />
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={resetBusy || otpTimer.expirySecondsLeft <= 0}>
                    {resetBusy ? 'Verifying…' : 'Verify OTP'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={resetBusy || otpTimer.resendSecondsLeft > 0}
                    onClick={() => handleAdminRequestOtp()}
                  >
                    {otpTimer.resendSecondsLeft > 0 ? `Resend (${otpTimer.formattedResend})` : 'Resend OTP'}
                  </button>
                </div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.75rem', cursor: 'pointer', textAlign: 'left', padding: 0 }}
                  onClick={() => {
                    otpTimer.clearEmailSession();
                    setOtpInput('');
                  }}
                >
                  Use another email
                </button>
              </form>
            )}

            {otpTimer.step === 'reset' && (
              <form onSubmit={handleAdminResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    placeholder="New Password (min 8 chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    minLength={8}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '0.6rem 2.2rem 0.6rem 0.6rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                  >
                    {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  placeholder="Confirm New Password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  minLength={8}
                  style={{ padding: '0.6rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff' }}
                />
                <button type="submit" className="btn btn-primary" disabled={resetBusy}>
                  {resetBusy ? 'Updating…' : 'Save New Password'}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem('biz_forgot_view:admin_portal');
                setForgotMode(false);
              }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.8rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, padding: 0 }}
            >
              <ArrowLeft size={14} /> Back to Sign In
            </button>
          </div>
        ) : (
        <form onSubmit={handleLogin} className="card" style={{ width: '100%', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ShieldCheck size={22} color="#dc2626" />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>BizInvoice Licensing Admin</h2>
          </div>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Web-only Vendor Portal (MongoDB Atlas Licensing Control Plane)
          </p>
          <input
            type="email"
            placeholder="Admin Email (swalimohd048@gmail.com)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            style={{ padding: '0.6rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff' }}
          />
          <div style={{ position: 'relative' }}>
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={{ width: '100%', boxSizing: 'border-box', padding: '0.6rem 2.2rem 0.6rem 0.6rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff' }}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => {
                otpTimer.setEmail(email || 'swalimohd048@gmail.com');
                sessionStorage.setItem('biz_forgot_view:admin_portal', '1');
                setForgotMode(true);
              }}
              style={{ background: 'none', border: 'none', color: '#93c5fd', fontSize: '0.78rem', cursor: 'pointer', padding: 0 }}
            >
              Forgot password?
            </button>
          </div>
          <button type="submit" className="btn btn-primary" disabled={loggingIn}>
            {loggingIn ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
        )}
      </div>
    );
  }

  const pendingApprovalCount = subscriptions.filter((s) => s.status === 'pending_approval').length;

  const tabs: { id: Tab; label: string; Icon: React.FC<any> }[] = [
    { id: 'overview', label: 'Overview', Icon: TrendingUp },
    { id: 'customers', label: 'Customers', Icon: Users },
    { id: 'plans', label: `Plans (${plans.length})`, Icon: Layers },
    { id: 'trials', label: 'Trials & Policy', Icon: Clock },
    { id: 'devices', label: 'Devices', Icon: Laptop },
    { id: 'licenses', label: 'Licenses', Icon: KeyRound },
    { id: 'subscriptions', label: `Subscriptions${pendingApprovalCount > 0 ? ` (${pendingApprovalCount} Pending)` : ''}`, Icon: ShieldCheck },
    { id: 'payments', label: 'Payments', Icon: CreditCard },
    { id: 'audit', label: 'Audit Logs', Icon: Activity },
  ];

  const openActionModal = (cfg: {
    title: string;
    subtitle?: string;
    reasonLabel?: string;
    reasonPlaceholder?: string;
    defaultReason: string;
    confirmLabel: string;
    variant?: 'primary' | 'danger' | 'neutral';
    numberInput?: { label: string; value: number; min: number; max: number };
    requireReason?: boolean;
    onConfirm: (reason: string, numberValue?: number) => Promise<void>;
  }) => {
    setActionModal({
      title: cfg.title,
      subtitle: cfg.subtitle,
      reasonLabel: cfg.reasonLabel || 'Message / Audit Reason',
      reasonPlaceholder: cfg.reasonPlaceholder || 'Enter a clear message or audit reason...',
      reasonValue: cfg.defaultReason,
      confirmLabel: cfg.confirmLabel,
      variant: cfg.variant || 'primary',
      numberInput: cfg.numberInput,
      requireReason: cfg.requireReason ?? true,
      onConfirm: cfg.onConfirm,
    });
  };

  const runAdminAction = async (fn: () => Promise<void>, fallbackErr = 'Action failed') => {
    try {
      await fn();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || fallbackErr);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ background: '#991b1b', padding: '0.6rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 800 }}>
          <ShieldCheck size={18} />
          <span>BizInvoice Vendor Licensing Control Plane</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.8rem' }}>
          <span>{adminUser.email} ({adminUser.role})</span>
          <button className="btn" onClick={() => loadData(false)} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button className="btn" onClick={handleLogout}>
            <LogOut size={13} /> Sign Out
          </button>
        </div>
      </header>

      <nav style={{ display: 'flex', gap: '0.35rem', padding: '0.65rem 1.25rem', background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto' }}>
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`btn ${tab === id ? 'btn-primary' : ''}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </nav>

      <main style={{ padding: '1.25rem', maxWidth: 1380, width: '100%', margin: '0 auto' }}>
        {tab === 'overview' && overview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
              {[
                ['Pending Approvals', pendingApprovalCount],
                ['Total Customers', overview.totalCustomers],
                ['Active Subscriptions', overview.activeSubscriptions],
                ['Active Trials', overview.activeTrials],
                ['Expired Trials', overview.expiredTrials],
                ['MRR (INR)', `₹${overview.monthlyRecurringRevenue}`],
                ['Failed Payments', overview.failedPayments],
                ['Active Devices', overview.deviceActivations],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="card"
                  onClick={label === 'Pending Approvals' ? () => setTab('subscriptions') : undefined}
                  style={{
                    ...(label === 'Pending Approvals' ? { cursor: 'pointer' } : {}),
                    ...(label === 'Pending Approvals' && Number(val) > 0
                      ? { borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.08)' }
                      : {}),
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{label}</div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, marginTop: '0.25rem' }}>{val}</div>
                </div>
              ))}
            </div>

            {pendingApprovalCount > 0 && (
              <div className="card" style={{ borderColor: '#f59e0b' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0, color: '#fbbf24' }}>
                    Pending Plan Approval Requests ({pendingApprovalCount})
                  </h3>
                  <button className="btn" onClick={() => setTab('subscriptions')}>
                    View All Subscriptions
                  </button>
                </div>
                <table>
                  <thead>
                    <tr><th>Customer</th><th>Requested Plan</th><th>Notes / Ref</th><th>Requested At</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {subscriptions
                      .filter((s) => s.status === 'pending_approval')
                      .map((s) => (
                        <tr key={s._id}>
                          <td>{s.customerId?.email || String(s.customerId)}</td>
                          <td><strong>{s.planId?.name || String(s.planId)} ({s.billingInterval})</strong></td>
                          <td>{s.requestNotes || 'Requested from client app'}</td>
                          <td>{new Date(s.createdAt).toLocaleString()}</td>
                          <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              className="btn btn-primary"
                              onClick={async () => {
                                await licensingAdminClient.post(`/admin/subscriptions/${s._id}/approve`, {
                                  reason: 'Approved by Super Admin',
                                });
                                toast.success(`Approved ${s.planId?.name || 'plan'} for ${s.customerId?.email || 'customer'}`);
                                loadData(false);
                              }}
                            >
                              Approve & Issue License
                            </button>
                            <button
                              className="btn btn-danger"
                              onClick={async () => {
                                await licensingAdminClient.post(`/admin/subscriptions/${s._id}/reject`, {
                                  reason: 'Declined by administrator',
                                });
                                toast.info('Request rejected');
                                loadData(false);
                              }}
                            >
                              Reject
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3 style={{ margin: 0 }}>Razorpay Payment Gateway Feature</h3>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Current mode: <strong>{settings?.razorpayEnabled ? 'ACTIVE (Customers pay online via Razorpay)' : 'INACTIVE (Plans require manual Admin approval)'}</strong>
                </p>
              </div>
              {settings && (
                <button
                  className={`btn ${settings.razorpayEnabled ? 'btn-danger' : 'btn-primary'}`}
                  onClick={() => {
                    const next = !settings.razorpayEnabled;
                    openActionModal({
                      title: next ? 'Activate Razorpay Online Payments' : 'Deactivate Razorpay Checkout',
                      defaultReason: next
                        ? 'Activate Razorpay online payments'
                        : 'Deactivate Razorpay (use admin approval mode)',
                      confirmLabel: next ? 'Activate Razorpay' : 'Deactivate Razorpay',
                      variant: next ? 'primary' : 'danger',
                      onConfirm: async (reason) => {
                        await licensingAdminClient.patch('/admin/settings', { razorpayEnabled: next, reason });
                        toast.success(`Razorpay is now ${next ? 'ACTIVE' : 'INACTIVE'}`);
                        await loadData();
                      },
                    });
                  }}
                >
                  {settings.razorpayEnabled ? 'Deactivate Razorpay' : 'Activate Razorpay'}
                </button>
              )}
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Active Devices by OS & Architecture</h3>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                {(overview.platformBreakdown || []).map((b: any, i: number) => (
                  <div key={i} style={{ padding: '0.5rem 0.85rem', background: 'var(--bg-app)', borderRadius: 6, fontSize: '0.82rem' }}>
                    <strong>{b._id.platform}</strong> / {b._id.architecture}: <strong>{b.count}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'customers' && (
          <div className="card">
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <div style={{ position: 'relative', flex: 1, maxWidth: 340 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
                <input
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search customers by name or email..."
                  style={{ width: '100%', padding: '0.45rem 0.6rem 0.45rem 2rem', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-app)', color: '#fff' }}
                />
              </div>
            </div>
            <table>
              <thead>
                <tr><th>Name</th><th>Email</th><th>Verified</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c._id}>
                    <td>{c.name}</td>
                    <td>{c.email}</td>
                    <td>{c.emailVerified ? 'Yes' : 'No'}</td>
                    <td>
                      <div>{c.accountStatus}</div>
                      {c.accountStatus === 'suspended' && c.suspensionReason && (
                        <div style={{ fontSize: '0.72rem', color: '#fca5a5', maxWidth: 220, marginTop: 2 }}>
                          Reason: {c.suspensionReason}
                        </div>
                      )}
                    </td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {(!c.emailVerified || c.accountStatus === 'pending_verification') && (
                        <button
                          className="btn"
                          onClick={() =>
                            runAdminAction(async () => {
                              await licensingAdminClient.post(`/admin/customers/${c._id}/verify`, {
                                reason: 'Verified by Super Admin',
                              });
                              toast.success(`Verified ${c.email}`);
                              await loadData();
                            }, 'Failed to verify customer')
                          }
                        >
                          Verify
                        </button>
                      )}
                      <button
                        className="btn btn-primary"
                        onClick={() => {
                          const available = plans.filter((p) => p.code !== 'trial' && p.isActive);
                          setGrantCustomer(c);
                          setGrantPlanCode(available[0]?.code || 'pro');
                          setGrantInterval('month');
                          setGrantDays(30);
                          setGrantReason('Approved by Super Admin');
                        }}
                      >
                        Approve Plan
                      </button>
                      <button
                        className="btn btn-danger"
                        onClick={() => {
                          const next = c.accountStatus === 'suspended' ? 'active' : 'suspended';
                          openActionModal({
                            title: next === 'suspended' ? `Suspend Customer (${c.email})` : `Restore Customer (${c.email})`,
                            subtitle:
                              next === 'suspended'
                                ? 'This message will be shown directly inside the customer desktop app and block access.'
                                : 'Restoring this account will allow the customer to sign in and sync their license again.',
                            reasonLabel: next === 'suspended' ? 'Message to Customer (shown in Desktop App)' : 'Restoration Reason',
                            reasonPlaceholder:
                              next === 'suspended'
                                ? 'e.g. Payment overdue — please contact billing support to restore access.'
                                : 'e.g. Payment verified and account restored.',
                            defaultReason:
                              next === 'suspended'
                                ? 'Account suspended by administrator — please contact support.'
                                : 'Account restored by administrator',
                            confirmLabel: next === 'suspended' ? 'Suspend & Send Message' : 'Restore Account',
                            variant: next === 'suspended' ? 'danger' : 'primary',
                            onConfirm: async (reason) => {
                              await licensingAdminClient.patch(`/admin/customers/${c._id}/status`, { accountStatus: next, reason });
                              toast.success(`Customer ${c.email} marked ${next}`);
                              await loadData();
                            },
                          });
                        }}
                      >
                        {c.accountStatus === 'suspended' ? 'Restore' : 'Suspend'}
                      </button>
                      {c.role !== 'admin' && c.role !== 'super_admin' && (
                        <button
                          className="btn btn-danger"
                          style={{ background: '#7f1d1d', borderColor: '#b91c1c' }}
                          onClick={() => {
                            openActionModal({
                              title: `Delete Customer Permanently (${c.email})`,
                              subtitle:
                                'Deletes customer profile, devices, licenses, trials, and subscriptions from licensing database so this email can re-register fresh.',
                              reasonLabel: 'Deletion Audit Reason',
                              defaultReason: 'Customer account deleted by Super Admin',
                              confirmLabel: 'Delete Permanently',
                              variant: 'danger',
                              onConfirm: async (reason) => {
                                await licensingAdminClient.delete(`/admin/customers/${c._id}`, {
                                  data: { reason },
                                });
                                toast.success(`Deleted ${c.email} — email is now free to re-register`);
                                await loadData();
                              },
                            });
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'plans' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Create New Plan</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem' }}>
                <input placeholder="Code (e.g. enterprise)" value={newPlan.code} onChange={(e) => setNewPlan({ ...newPlan, code: e.target.value })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                <input placeholder="Display Name" value={newPlan.name} onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                <input placeholder="Description" value={newPlan.description} onChange={(e) => setNewPlan({ ...newPlan, description: e.target.value })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                <input type="number" placeholder="Monthly INR" value={newPlan.monthlyPrice} onChange={(e) => setNewPlan({ ...newPlan, monthlyPrice: Number(e.target.value) })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                <input type="number" placeholder="Annual INR" value={newPlan.annualPrice} onChange={(e) => setNewPlan({ ...newPlan, annualPrice: Number(e.target.value) })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                <input type="number" placeholder="Max Devices" value={newPlan.maxDevices} onChange={(e) => setNewPlan({ ...newPlan, maxDevices: Number(e.target.value) })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                {!newPlan.unlimitedInvoices && (
                  <input type="number" placeholder="Max Invoices" value={newPlan.maxInvoices} onChange={(e) => setNewPlan({ ...newPlan, maxInvoices: Number(e.target.value) })} style={{ padding: '0.45rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
                )}
              </div>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.75rem', fontSize: '0.82rem' }}>
                <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={newPlan.unlimitedInvoices} onChange={(e) => setNewPlan({ ...newPlan, unlimitedInvoices: e.target.checked })} /> Unlimited Invoices</label>
                <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={newPlan.advancedReports} onChange={(e) => setNewPlan({ ...newPlan, advancedReports: e.target.checked })} /> Advanced Reports</label>
                <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={newPlan.customTemplates} onChange={(e) => setNewPlan({ ...newPlan, customTemplates: e.target.checked })} /> Custom Templates</label>
                <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={newPlan.multipleUsers} onChange={(e) => setNewPlan({ ...newPlan, multipleUsers: e.target.checked })} /> Multi-User</label>
                <button
                  className="btn btn-primary"
                  style={{ marginLeft: 'auto' }}
                  onClick={async () => {
                    try {
                      await licensingAdminClient.post('/admin/plans', {
                        code: newPlan.code,
                        name: newPlan.name,
                        description: newPlan.description || `${newPlan.name} subscription plan`,
                        monthlyPrice: newPlan.monthlyPrice,
                        annualPrice: newPlan.annualPrice,
                        currency: 'INR',
                        billingInterval: 'month',
                        features: {
                          maxInvoices: newPlan.unlimitedInvoices ? -1 : newPlan.maxInvoices,
                          advancedReports: newPlan.advancedReports,
                          customTemplates: newPlan.customTemplates,
                          multipleUsers: newPlan.multipleUsers,
                          maxDevices: newPlan.maxDevices,
                        },
                      });
                      toast.success('Plan created');
                      loadData();
                    } catch (err: any) {
                      toast.error(err?.response?.data?.message || 'Failed to create plan');
                    }
                  }}
                >
                  Create Plan
                </button>
              </div>
            </div>
            <div className="card">
              <table>
                <thead><tr><th>Code</th><th>Name</th><th>Monthly / Annual</th><th>Invoices Limit</th><th>Active</th><th>Actions</th></tr></thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p._id}>
                      <td>{p.code}</td>
                      <td>{p.name} (v{p.version})</td>
                      <td>₹{p.monthlyPrice} / ₹{p.annualPrice}</td>
                      <td>{p.features?.maxInvoices === -1 ? 'Unlimited' : p.features?.maxInvoices}</td>
                      <td>{p.isActive ? 'Enabled' : 'Disabled'}</td>
                      <td>
                        <button
                          className="btn"
                          onClick={() => {
                            openActionModal({
                              title: `${p.isActive ? 'Disable' : 'Enable'} Plan (${p.name})`,
                              defaultReason: p.isActive ? 'Disable plan visibility' : 'Enable plan visibility',
                              confirmLabel: p.isActive ? 'Disable Plan' : 'Enable Plan',
                              variant: p.isActive ? 'danger' : 'primary',
                              onConfirm: async (reason) => {
                                await licensingAdminClient.patch(`/admin/plans/${p._id}`, { isActive: !p.isActive, reason });
                                toast.success(`Plan ${p.name} ${!p.isActive ? 'enabled' : 'disabled'}`);
                                await loadData();
                              },
                            });
                          }}
                        >
                          {p.isActive ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'trials' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {settings && (
              <div className="card" style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span>Default Trial Days: <strong>{settings.defaultTrialDays}</strong></span>
                <button
                  className="btn"
                  onClick={() => {
                    openActionModal({
                      title: 'Change Default Trial Duration',
                      numberInput: {
                        label: 'Default Trial Days (1–90)',
                        value: Number(settings.defaultTrialDays || 7),
                        min: 1,
                        max: 90,
                      },
                      defaultReason: 'Update default trial duration',
                      confirmLabel: 'Save Trial Duration',
                      onConfirm: async (reason, numberValue) => {
                        const days = Number(numberValue);
                        await licensingAdminClient.patch('/admin/settings', { defaultTrialDays: days, reason });
                        toast.success(`Default trial updated to ${days} days`);
                        await loadData();
                      },
                    });
                  }}
                >
                  Change Default Trial Duration
                </button>
                <span style={{ marginLeft: '1rem' }}>
                  Razorpay Checkout: <strong>{settings.razorpayEnabled ? 'ACTIVE' : 'INACTIVE (Admin Approval Mode)'}</strong>
                </span>
                <button
                  className={`btn ${settings.razorpayEnabled ? 'btn-danger' : 'btn-primary'}`}
                  onClick={() => {
                    const next = !settings.razorpayEnabled;
                    openActionModal({
                      title: next ? 'Activate Razorpay Online Payments' : 'Deactivate Razorpay Checkout',
                      defaultReason: next ? 'Activate Razorpay online payments' : 'Deactivate Razorpay',
                      confirmLabel: next ? 'Activate Razorpay' : 'Deactivate Razorpay',
                      variant: next ? 'primary' : 'danger',
                      onConfirm: async (reason) => {
                        await licensingAdminClient.patch('/admin/settings', { razorpayEnabled: next, reason });
                        toast.success(`Razorpay is now ${next ? 'ACTIVE' : 'INACTIVE'}`);
                        await loadData();
                      },
                    });
                  }}
                >
                  {settings.razorpayEnabled ? 'Deactivate Razorpay' : 'Activate Razorpay'}
                </button>
              </div>
            )}
            <div className="card">
              <table>
                <thead><tr><th>Customer</th><th>Status</th><th>Expires</th><th>Duration</th><th>Actions</th></tr></thead>
                <tbody>
                  {trials.map((t) => (
                    <tr key={t._id}>
                      <td>{t.customerId?.email || String(t.customerId)}</td>
                      <td>{t.status}</td>
                      <td>{new Date(t.expiresAt).toLocaleString()}</td>
                      <td>{t.durationDays}d</td>
                      <td style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="btn"
                          onClick={() => {
                            openActionModal({
                              title: `Extend Trial (${t.customerId?.email || String(t.customerId)})`,
                              numberInput: { label: 'Extra Days', value: 7, min: 1, max: 90 },
                              defaultReason: 'Customer requested trial extension',
                              confirmLabel: 'Extend Trial',
                              onConfirm: async (reason, numberValue) => {
                                const extraDays = Number(numberValue || 7);
                                await licensingAdminClient.patch(`/admin/trials/${t._id}/extend`, { extraDays, reason });
                                toast.success(`Trial extended by ${extraDays} days`);
                                await loadData();
                              },
                            });
                          }}
                        >
                          +7 Days
                        </button>
                        <button
                          className="btn btn-danger"
                          onClick={() => {
                            openActionModal({
                              title: `Revoke Trial (${t.customerId?.email || String(t.customerId)})`,
                              subtitle: 'This revokes active trial access and sends your revocation reason to the customer.',
                              reasonLabel: 'Revocation Reason (shown to user)',
                              defaultReason: 'Trial revoked due to policy violation',
                              confirmLabel: 'Revoke Trial',
                              variant: 'danger',
                              onConfirm: async (reason) => {
                                await licensingAdminClient.post(`/admin/trials/${t._id}/revoke`, { reason });
                                toast.success('Trial revoked');
                                await loadData();
                              },
                            });
                          }}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'devices' && (
          <div className="card">
            <table>
              <thead><tr><th>Customer</th><th>Device ID</th><th>Platform / Arch</th><th>App Version</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d._id}>
                    <td>{d.customerId?.email || String(d.customerId)}</td>
                    <td><code>{d.deviceId}</code></td>
                    <td>{d.platform} / {d.architecture}</td>
                    <td>{d.applicationVersion}</td>
                    <td>{d.status}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn"
                        onClick={() => {
                          openActionModal({
                            title: `Deactivate Device (${d.deviceId})`,
                            defaultReason: 'Admin deactivation',
                            confirmLabel: 'Deactivate Device',
                            variant: 'neutral',
                            onConfirm: async (reason) => {
                              await licensingAdminClient.post(`/admin/devices/${d._id}/deactivate`, { reason });
                              toast.success('Device deactivated');
                              await loadData();
                            },
                          });
                        }}
                      >
                        Deactivate
                      </button>
                      <button
                        className="btn btn-danger"
                        onClick={() => {
                          openActionModal({
                            title: `Revoke Device (${d.deviceId})`,
                            subtitle: 'Revokes all licenses on this device and displays your reason to the user.',
                            reasonLabel: 'Revocation Message to User',
                            defaultReason: 'Device revoked by administrator',
                            confirmLabel: 'Revoke Device',
                            variant: 'danger',
                            onConfirm: async (reason) => {
                              await licensingAdminClient.post(`/admin/devices/${d._id}/revoke`, { reason });
                              toast.success('Device revoked');
                              await loadData();
                            },
                          });
                        }}
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'licenses' && (
          <div className="card">
            <table>
              <thead><tr><th>License ID</th><th>Customer</th><th>Plan</th><th>Expires</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {licenses.map((l) => (
                  <tr key={l._id}>
                    <td><code>{l.licenseId}</code></td>
                    <td>{l.customerId?.email || String(l.customerId)}</td>
                    <td>{l.planId?.code}</td>
                    <td>{new Date(l.expiresAt).toLocaleDateString()}</td>
                    <td>{l.revocationStatus}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn"
                        onClick={() => {
                          openActionModal({
                            title: `Renew License (${l.licenseId})`,
                            numberInput: { label: 'Extend Days', value: 30, min: 0, max: 3650 },
                            defaultReason: 'Renew license +30 days',
                            confirmLabel: 'Renew License',
                            onConfirm: async (reason, numberValue) => {
                              await licensingAdminClient.post(`/admin/licenses/${l._id}/renew`, {
                                extendDays: Number(numberValue ?? 30),
                                reason,
                              });
                              toast.success('Replacement signed license issued');
                              await loadData();
                            },
                          });
                        }}
                      >
                        Renew +30d
                      </button>
                      <button
                        className="btn btn-danger"
                        onClick={() => {
                          openActionModal({
                            title: `Revoke License (${l.licenseId})`,
                            subtitle: 'Desktop app will block access and display this reason message to the user.',
                            reasonLabel: 'Revocation Message to User',
                            defaultReason: 'License revoked by administrator',
                            confirmLabel: 'Revoke License',
                            variant: 'danger',
                            onConfirm: async (reason) => {
                              await licensingAdminClient.post(`/admin/licenses/${l._id}/revoke`, { reason });
                              toast.success('License revoked');
                              await loadData();
                            },
                          });
                        }}
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'subscriptions' && (
          <div className="card">
            <table>
              <thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Paid Through / Notes</th><th>Actions</th></tr></thead>
              <tbody>
                {subscriptions.map((s) => (
                  <tr key={s._id}>
                    <td>{s.customerId?.email || String(s.customerId)}</td>
                    <td>{s.planId?.name || String(s.planId)} ({s.billingInterval})</td>
                    <td><strong>{s.status}</strong></td>
                    <td>
                      {s.status === 'pending_approval'
                        ? (s.requestNotes || 'Awaiting admin approval')
                        : new Date(s.paidThroughAt).toLocaleDateString()}
                    </td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {s.status === 'pending_approval' ? (
                        <>
                          <button
                            className="btn btn-primary"
                            onClick={() =>
                              runAdminAction(async () => {
                                await licensingAdminClient.post(`/admin/subscriptions/${s._id}/approve`, {
                                  reason: 'Approved by Super Admin',
                                });
                                toast.success('Plan approved & license issued');
                                await loadData(false);
                              }, 'Failed to approve subscription')
                            }
                          >
                            Approve & Issue License
                          </button>
                          <button
                            className="btn btn-danger"
                            onClick={() => {
                              openActionModal({
                                title: `Reject Plan Request (${s.customerId?.email || String(s.customerId)})`,
                                defaultReason: 'Declined by administrator',
                                confirmLabel: 'Reject Request',
                                variant: 'danger',
                                onConfirm: async (reason) => {
                                  await licensingAdminClient.post(`/admin/subscriptions/${s._id}/reject`, { reason });
                                  toast.info('Request rejected');
                                  await loadData(false);
                                },
                              });
                            }}
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="btn"
                            onClick={() => {
                              openActionModal({
                                title: `Reactivate Subscription (${s.customerId?.email || String(s.customerId)})`,
                                defaultReason: 'Admin reactivated subscription',
                                confirmLabel: 'Reactivate Subscription',
                                onConfirm: async (reason) => {
                                  await licensingAdminClient.post(`/admin/subscriptions/${s._id}/manage`, { action: 'reactivate', reason });
                                  toast.success('Subscription reactivated');
                                  await loadData();
                                },
                              });
                            }}
                          >
                            Reactivate
                          </button>
                          <button
                            className="btn btn-danger"
                            onClick={() => {
                              openActionModal({
                                title: `Suspend Subscription (${s.customerId?.email || String(s.customerId)})`,
                                subtitle: 'Suspends subscription entitlement and records your reason for the user.',
                                reasonLabel: 'Suspension Message to User',
                                defaultReason: 'Subscription suspended by administrator',
                                confirmLabel: 'Suspend Subscription',
                                variant: 'danger',
                                onConfirm: async (reason) => {
                                  await licensingAdminClient.post(`/admin/subscriptions/${s._id}/manage`, { action: 'suspend', reason });
                                  toast.success('Subscription suspended');
                                  await loadData();
                                },
                              });
                            }}
                          >
                            Suspend
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'payments' && (
          <div className="card">
            <table>
              <thead><tr><th>Customer</th><th>Provider Ref</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p._id}>
                    <td>{p.customerId?.email || String(p.customerId)}</td>
                    <td><code>{p.providerPaymentId}</code></td>
                    <td>{p.currency} {p.amount}</td>
                    <td>{p.status}</td>
                    <td>{new Date(p.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'audit' && (
          <div className="card">
            <table>
              <thead><tr><th>Timestamp</th><th>Action</th><th>Admin</th><th>Entity</th><th>Reason</th></tr></thead>
              <tbody>
                {auditLogs.map((a) => (
                  <tr key={a._id}>
                    <td>{new Date(a.createdAt).toLocaleString()}</td>
                    <td><code>{a.action}</code></td>
                    <td>{a.administratorId?.email || 'System'}</td>
                    <td>{a.entityType} {a.entityId}</td>
                    <td>{a.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {grantCustomer && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, padding: '1rem' }}>
          <form
            className="card"
            style={{ width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
            onSubmit={async (e) => {
              e.preventDefault();
              await runAdminAction(async () => {
                const res = await licensingAdminClient.post(`/admin/customers/${grantCustomer._id}/approve-plan`, {
                  planCode: grantPlanCode,
                  billingInterval: grantInterval,
                  durationDays: grantDays,
                  reason: grantReason,
                });
                const count = res.data?.data?.issuedLicensesCount ?? 0;
                toast.success(
                  count > 0
                    ? `Approved ${grantPlanCode} plan & issued ${count} signed device license(s)`
                    : `Approved ${grantPlanCode} plan (0 devices registered yet — Desktop downloads on Sign In / Sync)`
                );
                setGrantCustomer(null);
                await loadData();
              }, 'Failed to approve plan');
            }}
          >
            <h3 style={{ margin: 0 }}>Approve Plan for {grantCustomer.email}</h3>
            <select
              value={grantPlanCode}
              onChange={(e) => setGrantPlanCode(e.target.value)}
              style={{ padding: '0.5rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
            >
              {plans.filter((p) => p.code !== 'trial' && p.isActive).map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} ({p.code}) — ₹{p.monthlyPrice}/mo
                </option>
              ))}
            </select>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <select
                value={grantInterval}
                onChange={(e) => {
                  const next = e.target.value as 'month' | 'year';
                  setGrantInterval(next);
                  setGrantDays(next === 'year' ? 365 : 30);
                }}
                style={{ padding: '0.5rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
              >
                <option value="month">Monthly</option>
                <option value="year">Annual</option>
              </select>
              <input
                type="number"
                min={1}
                value={grantDays}
                onChange={(e) => setGrantDays(Number(e.target.value))}
                placeholder="Days"
                style={{ padding: '0.5rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
              />
            </div>
            <input
              required
              minLength={3}
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
              placeholder="Approval reason"
              style={{ padding: '0.5rem', background: 'var(--bg-app)', color: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button type="button" className="btn" onClick={() => setGrantCustomer(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">Approve &amp; Issue License</button>
            </div>
          </form>
        </div>
      )}

      {actionModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.68)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 60,
            padding: '1rem',
          }}
        >
          <form
            className="card"
            style={{ width: '100%', maxWidth: 460, display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
            onSubmit={async (e) => {
              e.preventDefault();
              const cleanReason = actionModal.reasonValue.trim();
              if (actionModal.requireReason && cleanReason.length < 3) {
                toast.error('Please enter a message/reason of at least 3 characters.');
                return;
              }
              setActionSubmitting(true);
              try {
                await actionModal.onConfirm(cleanReason, actionModal.numberInput?.value);
                setActionModal(null);
              } catch (err: any) {
                toast.error(err?.response?.data?.message || err?.message || 'Action failed');
              } finally {
                setActionSubmitting(false);
              }
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{actionModal.title}</h3>
              {actionModal.subtitle && (
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  {actionModal.subtitle}
                </p>
              )}
            </div>

            {actionModal.numberInput && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {actionModal.numberInput.label}
                </label>
                <input
                  type="number"
                  required
                  min={actionModal.numberInput.min}
                  max={actionModal.numberInput.max}
                  value={actionModal.numberInput.value}
                  onChange={(e) =>
                    setActionModal((prev) =>
                      prev && prev.numberInput
                        ? { ...prev, numberInput: { ...prev.numberInput, value: Number(e.target.value) } }
                        : prev
                    )
                  }
                  style={{
                    padding: '0.5rem 0.65rem',
                    background: 'var(--bg-app)',
                    color: '#fff',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 6,
                  }}
                />
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {actionModal.reasonLabel}
              </label>
              <textarea
                rows={3}
                required={actionModal.requireReason}
                minLength={actionModal.requireReason ? 3 : 0}
                maxLength={500}
                value={actionModal.reasonValue}
                placeholder={actionModal.reasonPlaceholder}
                onChange={(e) =>
                  setActionModal((prev) => (prev ? { ...prev, reasonValue: e.target.value } : prev))
                }
                style={{
                  padding: '0.55rem 0.65rem',
                  background: 'var(--bg-app)',
                  color: '#fff',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  resize: 'vertical',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn"
                disabled={actionSubmitting}
                onClick={() => setActionModal(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionSubmitting}
                className={`btn ${
                  actionModal.variant === 'danger'
                    ? 'btn-danger'
                    : actionModal.variant === 'primary'
                      ? 'btn-primary'
                      : ''
                }`}
              >
                {actionSubmitting ? 'Processing...' : actionModal.confirmLabel}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default App;


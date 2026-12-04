import React, { useEffect, useState } from 'react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { toast } from 'sonner';
import {
  ShieldCheck,
  RefreshCw,
  Wifi,
  WifiOff,
  Laptop,
  Clock,
  Sparkles,
  Check,
  AlertTriangle,
  Lock,
  KeyRound,
  LogOut,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLicenseStore } from '../../store/license.store';
import { useAuthStore } from '../../store/auth.store';
import { useInvoiceThemeStore } from '../../store/invoiceTheme.store';
import { isDesktop } from '../../utils/platform';
import { ForgotPasswordOtpPanel } from '../../components/auth/ForgotPasswordOtpPanel';
import { useOtpSessionTimer } from '../../hooks/useOtpSessionTimer';

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SubscriptionPage: React.FC = () => {
  const {
    status,
    plans,
    razorpayEnabled,
    pendingRequest,
    invoiceCount,
    loading,
    error,
    loadLicenseStatus,
    loadPlans,
    syncNow,
    activateTrial,
    refreshLicense,
    loginLicensing,
    requestRegistrationOtp,
    verifyRegistrationOtp,
    registerLicensing,
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    resetPasswordWithOtp,
    deactivateDevice,
    logoutLicensing,
    startCheckout,
    requestPlanApproval,
    cancelSubscription,
  } = useLicenseStore();

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>(() => {
    try {
      return sessionStorage.getItem('biz_forgot_view:customer_licensing') === '1' ? 'forgot' : 'login';
    } catch {
      return 'login';
    }
  });
  const [regOtpStep, setRegOtpStep] = useState<'details' | 'otp'>('details');
  const [billingInterval, setBillingInterval] = useState<'month' | 'year'>('month');
  const [approvalNote, setApprovalNote] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [regOtp, setRegOtp] = useState('');
  const [busy, setBusy] = useState(false);

  const regOtpTimer = useOtpSessionTimer('subscription_register_otp');

  const navigate = useNavigate();
  const desktopEnv = isDesktop();
  const authUser = useAuthStore((s) => s.user);
  const isLocalAdmin = authUser?.role === 'ADMIN' || authUser?.role === 'SUPER_ADMIN';
  const companyName = useInvoiceThemeStore((s) => s.themeConfig.companyName);

  useEffect(() => {
    loadLicenseStatus();
    loadPlans();
  }, [loadLicenseStatus, loadPlans]);

  // Auto-refresh when returning to Desktop/Web tab or awaiting admin approval
  useEffect(() => {
    if (!status?.authenticated) return;
    const refresh = () => {
      if (desktopEnv && pendingRequest) {
        syncNow().catch(() => {});
      } else {
        loadLicenseStatus().catch(() => {});
        loadPlans().catch(() => {});
      }
    };
    const onFocus = () => refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = pendingRequest ? window.setInterval(refresh, 10000) : null;
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [status?.authenticated, pendingRequest, desktopEnv, syncNow, loadLicenseStatus, loadPlans]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (authMode === 'login') {
        await loginLicensing(email.trim(), password);
        toast.success('Signed into licensing account');
      } else if (authMode === 'register' && regOtpStep === 'details') {
        const cleanEmail = email.trim().toLowerCase();
        const cleanName = name.trim();
        const otpRes = await requestRegistrationOtp(cleanName, cleanEmail);
        regOtpTimer.startOrSyncSession(otpRes);
        setRegOtp('');
        setRegOtpStep('otp');
        toast.success(`Verify your email: 6-digit OTP sent to ${cleanEmail}`);
      } else if (authMode === 'register' && regOtpStep === 'otp') {
        const cleanEmail = email.trim().toLowerCase();
        const cleanName = name.trim();
        const cleanOtp = regOtp.trim();
        if (!/^\d{6}$/.test(cleanOtp)) {
          throw new Error('Please enter the 6-digit OTP sent to your email.');
        }
        const verified = await verifyRegistrationOtp(cleanEmail, cleanOtp);
        await registerLicensing(cleanName, cleanEmail, password, {
          verificationToken: verified.verificationToken,
        });
        regOtpTimer.clearEmailSession(cleanEmail);
        setRegOtpStep('details');
        setRegOtp('');
        toast.success('Email verified! Account created and signed into Subscription.');
        await loadLicenseStatus();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Licensing authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleResendRegOtp = async () => {
    setBusy(true);
    try {
      const otpRes = await requestRegistrationOtp(name.trim(), email.trim().toLowerCase());
      regOtpTimer.startOrSyncSession(otpRes);
      if (otpRes.alreadyActive) {
        toast.info('Please wait for the active resend cooldown timer.');
      } else {
        toast.success(`Verification OTP resent to ${email.trim().toLowerCase()}`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Unable to resend verification OTP');
    } finally {
      setBusy(false);
    }
  };

  const handleActivateTrial = async () => {
    setBusy(true);
    try {
      await activateTrial();
      toast.success('7-day Free Trial activated and cryptographically bound to this device!');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to activate trial');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      await refreshLicense();
      toast.success('License refreshed from server');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to refresh license');
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivateDevice = async () => {
    setBusy(true);
    try {
      await deactivateDevice();
      toast.success('Device deactivated from this license slot');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to deactivate device');
    } finally {
      setBusy(false);
    }
  };

  const handleUpgrade = async (planCode: string) => {
    setBusy(true);
    try {
      if (razorpayEnabled) {
        const checkout = await startCheckout(planCode, billingInterval);
        if (checkout?.checkoutUrl) {
          toast.success('Checkout opened in your browser', {
            description: 'Complete payment securely via Razorpay, then click Sync Status.',
          });
        }
      } else {
        await requestPlanApproval(planCode, billingInterval, approvalNote.trim() || undefined);
        setApprovalNote('');
        toast.success('Plan upgrade request sent for Administrator approval!', {
          description: 'Once approved by the admin, click Sync Status to activate your license.',
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to process upgrade request');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSubscription = async () => {
    setBusy(true);
    try {
      await cancelSubscription('Cancelled from desktop Subscription page');
      toast.success('Auto-renewal cancelled. Your access continues through the paid billing period.');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to cancel subscription');
    } finally {
      setBusy(false);
    }
  };

  const licenseVariant =
    status?.licenseStatus === 'active'
      ? 'success'
      : status?.licenseStatus === 'expired' || status?.licenseStatus === 'revoked'
      ? 'danger'
      : 'warning';

  const maxInvoices = status?.entitlements.features.maxInvoices ?? 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '1280px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0 }}>Account, Subscription &amp; Plans</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: '0.2rem' }}>
            View your signed-in account, active plan entitlements, trial status, device binding, and available plans
          </p>
        </div>

        {desktopEnv && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} />}
              isLoading={loading || busy}
              onClick={() => syncNow()}
            >
              Sync Status
            </Button>
            {status?.authenticated && status.licenseStatus === 'active' && (
              <Button
                variant="primary"
                size="sm"
                icon={<KeyRound size={14} />}
                isLoading={busy}
                onClick={handleRefresh}
              >
                Refresh License
              </Button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div
          style={{
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: 'rgba(239,68,68,0.1)',
            border: '1px solid rgba(239,68,68,0.35)',
            color: 'var(--danger)',
            fontSize: '0.84rem',
          }}
        >
          {error}
        </div>
      )}

      {/* Status Summary Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Signed-In Business Account
            </span>
            <Badge variant="info">{authUser?.role || 'USER'}</Badge>
          </div>
          <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {authUser?.name || 'Business User'}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            <span>Email: <strong>{authUser?.email || '—'}</strong></span>
            <span>Company: <strong>{companyName || 'Default Business'}</strong></span>
            <span>Environment: <strong>{desktopEnv ? 'Desktop App (License Enforced)' : 'Web Browser App'}</strong></span>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Active Plan & Status
            </span>
            <Badge variant={licenseVariant}>{status?.licenseStatus?.replace(/_/g, ' ') || 'checking'}</Badge>
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {status?.plan?.name || 'No Active License'}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            <span>Subscription: <strong>{status?.subscriptionStatus || 'unlicensed'}</strong></span>
            <span>Expires: <strong>{formatDate(status?.expiresAt ?? null)}</strong></span>
            {status?.subscriptionStatus === 'trialing' && (
              <span>Trial remaining: <strong>{status.remainingDays} day(s)</strong></span>
            )}
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Offline Lease & Sync
            </span>
            {status?.networkStatus === 'online' ? (
              <Badge variant="success"><Wifi size={11} style={{ marginRight: 4 }} />Online</Badge>
            ) : (
              <Badge variant="warning"><WifiOff size={11} style={{ marginRight: 4 }} />{status?.networkStatus || 'offline'}</Badge>
            )}
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Clock size={14} color="var(--primary-500)" />
              <span>Offline valid until: <strong>{formatDate(status?.offlineUntil ?? null)}</strong></span>
            </div>
            <span>Last server sync: <strong>{formatDate(status?.lastValidatedAt ?? null)}</strong></span>
            <span>
              Clock guard:{' '}
              <strong style={{ color: status?.clockRollbackDetected ? 'var(--danger)' : 'var(--success)' }}>
                {status?.clockRollbackDetected ? 'Rollback Detected' : 'Verified'}
              </strong>
            </span>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Device & Vault Security
            </span>
            <Badge variant={status?.deviceStatus === 'active' ? 'success' : 'neutral'}>
              {status?.deviceStatus || 'unregistered'}
            </Badge>
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Laptop size={14} color="var(--primary-500)" />
              <span>
                {status?.device ? `${status.device.platform} (${status.device.architecture})` : 'Web Browser Session'}
              </span>
            </div>
            <span>Secure vault: <strong>{status?.secureStorage.provider || 'browser'}</strong></span>
            <span>
              Invoice usage:{' '}
              <strong>
                {invoiceCount} / {maxInvoices === -1 ? 'Unlimited' : maxInvoices}
              </strong>
            </span>
          </div>
          {desktopEnv && status?.deviceStatus === 'active' && status.authenticated && (
            <div style={{ marginTop: '0.75rem' }}>
              <Button variant="secondary" size="sm" isLoading={busy} onClick={handleDeactivateDevice}>
                Deactivate This Device
              </Button>
            </div>
          )}
        </Card>
      </div>

      {/* Entitlements Matrix */}
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <ShieldCheck size={18} color="var(--primary-500)" />
          <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>Current Plan Entitlements</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.83rem' }}>
          {[
            { label: 'Create Invoices', ok: status?.entitlements.canCreateInvoices ?? true },
            { label: 'Existing Local Data', ok: status?.entitlements.canAccessExistingData ?? true },
            { label: 'Advanced Reports', ok: status?.entitlements.features.advancedReports ?? false },
            { label: 'Custom Templates', ok: status?.entitlements.features.customTemplates ?? false },
            { label: 'Multiple Users', ok: status?.entitlements.features.multipleUsers ?? false },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-app)',
              }}
            >
              {item.ok ? <Check size={15} color="#16a34a" /> : <Lock size={15} color="var(--text-muted)" />}
              <span style={{ fontWeight: 600 }}>{item.label}</span>
            </div>
          ))}
        </div>
      </Card>

      {/* Web Super Admin Shortcut */}
      {!desktopEnv && isLocalAdmin && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <strong style={{ fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <ShieldCheck size={17} color="#7c3aed" />
                Super Admin Controls: Create Plans &amp; Approve Customer Licenses
              </strong>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                Create custom subscription tiers, toggle Razorpay online payments, and approve or issue customer licenses.
              </div>
            </div>
            <Button variant="primary" size="sm" onClick={() => navigate('/admin?tab=licensing')}>
              Open Plans &amp; Approvals Manager →
            </Button>
          </div>
        </Card>
      )}

      {/* Licensing Account + Trial Activation */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
              {desktopEnv ? 'Licensing Account & 7-Day Free Trial' : 'Customer Licensing Account'}
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.2rem 0 0' }}>
              {status?.authenticated && status.licensingAccount?.email ? (
                <>
                  Signed into Licensing Server as{' '}
                  <strong>
                    {status.licensingAccount.name ? `${status.licensingAccount.name} (` : ''}
                    {status.licensingAccount.email}
                    {status.licensingAccount.name ? ')' : ''}
                  </strong>
                  {status.licensingAccount.role ? ` · ${status.licensingAccount.role}` : ''}
                </>
              ) : (
                'Sign in with your verified licensing account to request plan activation, track approvals, or manage your license. Business invoices always stay local.'
              )}
            </p>
          </div>
          {status?.authenticated && (
            <Button variant="secondary" size="sm" icon={<LogOut size={14} />} onClick={() => logoutLicensing()}>
              Sign Out Licensing Account
            </Button>
          )}
        </div>

        {status?.authenticated &&
          authUser?.email &&
          status.licensingAccount?.email &&
          authUser.email.toLowerCase() !== status.licensingAccount.email.toLowerCase() && (
            <div
              style={{
                marginBottom: '0.9rem',
                padding: '0.75rem 0.9rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                fontSize: '0.82rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>Account Mismatch Detected:</strong> Your local app login is{' '}
                <strong>{authUser.name} ({authUser.email})</strong>, but your saved Licensing session is{' '}
                <strong>{status.licensingAccount.email}</strong>. Plan requests are sent under{' '}
                <strong>{status.licensingAccount.email}</strong> until you switch.
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await logoutLicensing();
                  setEmail(authUser.email);
                  setAuthMode('login');
                  toast.info(`Signed out of ${status.licensingAccount?.email}. Please sign in with ${authUser.email}.`);
                }}
              >
                Switch Licensing Account to {authUser.email}
              </Button>
            </div>
          )}

        {!status?.authenticated ? (
          authMode === 'forgot' ? (
            <div style={{ maxWidth: '420px' }}>
              <ForgotPasswordOtpPanel
                scope="customer_licensing"
                title="Reset Licensing Password"
                subtitle="Enter your licensing email to verify OTP with session-persisted timer."
                defaultEmail={email || authUser?.email || ''}
                emailPlaceholder="swalimohd048@gmail.com"
                onRequestOtp={(targetEmail) => requestPasswordResetOtp(targetEmail)}
                onVerifyOtp={(targetEmail, otp) => verifyPasswordResetOtp(targetEmail, otp)}
                onResetPassword={(payload) => resetPasswordWithOtp(payload)}
                onBackToSignIn={() => {
                  sessionStorage.removeItem('biz_forgot_view:customer_licensing');
                  setAuthMode('login');
                }}
                onSuccess={(resetEmail) => {
                  setEmail(resetEmail);
                  setPassword('');
                }}
              />
            </div>
          ) : (
          <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxWidth: '420px' }}>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {(['login', 'register', 'forgot'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    if (m === 'forgot') {
                      sessionStorage.setItem('biz_forgot_view:customer_licensing', '1');
                    } else {
                      sessionStorage.removeItem('biz_forgot_view:customer_licensing');
                    }
                    if (m !== 'register') {
                      setRegOtpStep('details');
                    }
                    setAuthMode(m);
                  }}
                  style={{
                    padding: '0.35rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-medium)',
                    background: authMode === m ? 'var(--primary-500)' : 'var(--bg-app)',
                    color: authMode === m ? '#fff' : 'var(--text-secondary)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {m === 'login' ? 'Sign In' : m === 'register' ? 'Create Account' : 'Forgot Password'}
                </button>
              ))}
            </div>

            {authMode === 'register' && regOtpStep === 'otp' ? (
              <>
                <div
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(16, 185, 129, 0.1)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <strong>Verify your email:</strong> Enter the 6-digit OTP sent to{' '}
                  <strong>{email.trim().toLowerCase()}</strong> before creating your account.{' '}
                  ({regOtpTimer.expirySecondsLeft > 0 ? `Expires in ${regOtpTimer.formattedExpiry}` : 'Expired'})
                </div>
                {regOtpTimer.currentEntry?.devOtp && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--warning)' }}>
                    Dev Preview OTP: <strong>{regOtpTimer.currentEntry.devOtp}</strong>
                  </div>
                )}
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-Digit Verification OTP"
                  value={regOtp}
                  onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  style={{ padding: '0.55rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)', letterSpacing: '0.2rem', fontWeight: 700, textAlign: 'center' }}
                />
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button type="submit" variant="primary" size="sm" isLoading={busy}>
                    Verify Email &amp; Create Account
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={regOtpTimer.resendSecondsLeft > 0 || busy}
                    onClick={handleResendRegOtp}
                  >
                    {regOtpTimer.resendSecondsLeft > 0 ? `Resend in ${regOtpTimer.formattedResend}` : 'Resend OTP'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setRegOtpStep('details')}
                  >
                    Edit Details
                  </Button>
                </div>
              </>
            ) : (
              <>
                {authMode === 'register' && (
                  <input
                    type="text"
                    placeholder="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    style={{ padding: '0.55rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)' }}
                  />
                )}

                <input
                  type="email"
                  placeholder="Email Address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  style={{ padding: '0.55rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)' }}
                />

                <div style={{ position: 'relative' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Password (min 8 chars)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    style={{ width: '100%', boxSizing: 'border-box', padding: '0.55rem 2.4rem 0.55rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    style={{ position: 'absolute', right: '0.6rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>

                <Button type="submit" variant="primary" size="sm" isLoading={busy}>
                  {authMode === 'login' ? 'Sign In' : 'Verify Your Email'}
                </Button>
              </>
            )}
          </form>
          )
        ) : (
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {desktopEnv && status.licenseStatus === 'unlicensed' && (
              <Button variant="primary" icon={<Sparkles size={15} />} isLoading={busy} onClick={handleActivateTrial}>
                Activate 7-Day Free Trial
              </Button>
            )}
            {!desktopEnv && (
              <span style={{ fontSize: '0.82rem', color: 'var(--success)', fontWeight: 600 }}>
                Signed into Licensing Account — select any plan below to request admin approval or check status.
              </span>
            )}
            {(status.licenseStatus === 'expired' || status.licenseStatus === 'offline_lease_expired') && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--warning)', fontSize: '0.84rem' }}>
                <AlertTriangle size={16} />
                <span>Your existing invoices remain accessible. Renew or upgrade below to continue creating invoices.</span>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Plans Catalog */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>Available Subscription Plans</h2>
            <Badge variant={razorpayEnabled ? 'success' : 'info'}>
              {razorpayEnabled ? 'Online Payment: Razorpay Active' : 'Manual Admin Plan Approval'}
            </Badge>
          </div>
          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            {(['month', 'year'] as const).map((interval) => (
              <button
                key={interval}
                type="button"
                onClick={() => setBillingInterval(interval)}
                style={{
                  padding: '0.3rem 0.7rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-medium)',
                  background: billingInterval === interval ? 'var(--primary-500)' : 'var(--bg-card)',
                  color: billingInterval === interval ? '#fff' : 'var(--text-secondary)',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {interval === 'month' ? 'Monthly' : 'Annual (Save 2 mo)'}
              </button>
            ))}
            {desktopEnv && status?.subscriptionStatus === 'active' && (
              <Button variant="secondary" size="sm" isLoading={busy} onClick={handleCancelSubscription}>
                Cancel Auto-Renew
              </Button>
            )}
          </div>
        </div>

        {!razorpayEnabled && (
          <Card>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Online Razorpay checkout is currently turned off. Select a plan below to submit an activation request for administrator approval.
              </div>
              {pendingRequest && (
                <div style={{ padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.35)', fontSize: '0.82rem' }}>
                  <strong>Pending Admin Approval:</strong> {pendingRequest.plan?.name || 'Plan'} ({pendingRequest.billingInterval}) — requested {formatDate(pendingRequest.requestedAt)}.
                </div>
              )}
              <input
                type="text"
                placeholder="Optional note / payment reference for admin (e.g. UPI ref, phone number)"
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                style={{ padding: '0.45rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-primary)', fontSize: '0.82rem', maxWidth: '520px' }}
              />
            </div>
          </Card>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '1rem', marginTop: '0.75rem' }}>
          {plans
            .filter((p) => p.code !== 'trial')
            .map((plan) => {
              const isCurrent = status?.plan?.code === plan.code && status.licenseStatus === 'active';
              const isPendingPlan =
                pendingRequest?.plan?.code === plan.code &&
                pendingRequest?.billingInterval === billingInterval;
              const displayPrice = billingInterval === 'year' ? plan.annualPrice : plan.monthlyPrice;
              return (
                <Card key={plan.code}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>{plan.name}</h3>
                    {isCurrent && <Badge variant="success">Current</Badge>}
                    {isPendingPlan && !isCurrent && <Badge variant="warning">Pending Approval</Badge>}
                  </div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--primary-500)', margin: '0.25rem 0' }}>
                    ₹{displayPrice} <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-muted)' }}>/ {billingInterval}</span>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', minHeight: '2.2rem' }}>
                    {plan.description}
                  </p>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0', fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <li>• {plan.features.maxInvoices === -1 ? 'Unlimited invoices' : `Up to ${plan.features.maxInvoices} invoices`}</li>
                    <li>• {plan.features.maxDevices} device activation(s)</li>
                    <li>• {plan.features.advancedReports ? 'Advanced financial reports' : 'Standard sales report'}</li>
                    <li>• {plan.features.customTemplates ? 'Custom invoice templates' : 'Default invoice template'}</li>
                    <li>• {plan.features.multipleUsers ? 'Multi-user staff access' : 'Single admin access'}</li>
                  </ul>
                  <Button
                    variant={isCurrent || isPendingPlan ? 'secondary' : 'primary'}
                    size="sm"
                    disabled={isCurrent || isPendingPlan || busy || !status?.authenticated}
                    isLoading={busy}
                    onClick={() => handleUpgrade(plan.code)}
                  >
                    {isCurrent
                      ? 'Active Plan'
                      : isPendingPlan
                      ? 'Pending Admin Approval'
                      : !status?.authenticated
                      ? 'Sign In Licensing Above First'
                      : razorpayEnabled
                      ? `Upgrade to ${plan.name}`
                      : `Request ${plan.name} Approval`}
                  </Button>
                </Card>
              );
            })}
          {plans.length === 0 && (
            <Card>
              <p style={{ fontSize: '0.83rem', color: 'var(--text-muted)', margin: 0 }}>
                Connect to the licensing server to load subscription plans.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};


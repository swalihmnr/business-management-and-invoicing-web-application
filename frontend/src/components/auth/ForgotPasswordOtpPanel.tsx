import React, { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, Clock, Eye, EyeOff, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { useOtpSessionTimer } from '../../hooks/useOtpSessionTimer';
import { extractExactApiError } from '../../utils/apiError';

export interface OtpRequestResult {
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
  serverNow?: string;
  alreadyActive?: boolean;
  deliveryMode?: 'smtp' | 'dev_preview';
  devOtp?: string;
}

export interface OtpVerifyResult {
  verified: boolean;
  email: string;
  resetToken: string;
  expiresAt?: string;
}

interface ForgotPasswordOtpPanelProps {
  scope: string;
  title?: string;
  subtitle?: string;
  defaultEmail?: string;
  emailPlaceholder?: string;
  onRequestOtp: (email: string) => Promise<OtpRequestResult>;
  onVerifyOtp: (email: string, otp: string) => Promise<OtpVerifyResult>;
  onResetPassword: (input: {
    email: string;
    otp?: string;
    resetToken?: string;
    newPassword: string;
  }) => Promise<unknown>;
  onBackToSignIn: () => void;
  onSuccess?: (email: string) => void;
}

const fieldStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '0.62rem 0.8rem',
  background: 'var(--bg-app)',
  border: '1px solid var(--border-medium)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--text-primary)',
  fontSize: '0.88rem',
};

export const ForgotPasswordOtpPanel: React.FC<ForgotPasswordOtpPanelProps> = ({
  scope,
  title = 'Reset Password with OTP',
  subtitle = 'Enter your email address to receive a 6-digit verification code.',
  defaultEmail = '',
  emailPlaceholder = 'you@company.com',
  onRequestOtp,
  onVerifyOtp,
  onResetPassword,
  onBackToSignIn,
  onSuccess,
}) => {
  const {
    email,
    setEmail,
    step,
    currentEntry,
    expirySecondsLeft,
    resendSecondsLeft,
    formattedExpiry,
    formattedResend,
    startOrSyncSession,
    markOtpVerified,
    clearEmailSession,
  } = useOtpSessionTimer(scope, defaultEmail);

  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!email && defaultEmail) {
      setEmail(defaultEmail);
    }
  }, [defaultEmail, email, setEmail]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setError('Email address is required');
      return;
    }
    setBusy(true);
    try {
      const result = await onRequestOtp(trimmed);
      startOrSyncSession(result);
      if (result.alreadyActive) {
        toast.info('Using your active OTP timer from this session');
      } else if (result.deliveryMode === 'smtp') {
        toast.success(`6-digit OTP sent to ${result.email}`);
      } else {
        toast.success('6-digit OTP generated for verification');
      }
    } catch (err: any) {
      const msg = extractExactApiError(err, err?.message || 'Unable to send OTP');
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanedOtp)) {
      setError('Please enter the 6-digit numeric OTP');
      return;
    }
    if (expirySecondsLeft <= 0) {
      setError('This OTP has expired. Please resend a new OTP.');
      return;
    }
    setBusy(true);
    try {
      const result = await onVerifyOtp(email.trim().toLowerCase(), cleanedOtp);
      markOtpVerified(result.email || email.trim().toLowerCase(), result.resetToken, result.expiresAt);
      toast.success('OTP verified! Now set your new password.');
    } catch (err: any) {
      const msg = extractExactApiError(err, err?.message || 'OTP verification failed');
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      const normalized = email.trim().toLowerCase();
      await onResetPassword({
        email: normalized,
        resetToken: currentEntry?.resetToken,
        otp: currentEntry?.resetToken ? undefined : otp.trim(),
        newPassword,
      });
      clearEmailSession(normalized);
      toast.success('Password updated successfully! Please sign in with your new password.');
      onSuccess?.(normalized);
      onBackToSignIn();
    } catch (err: any) {
      const msg = extractExactApiError(err, err?.message || 'Failed to reset password');
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
          <KeyRound size={18} color="var(--primary-500)" />
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>{title}</h3>
        </div>
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>{subtitle}</p>
      </div>

      {/* Step progress indicator */}
      <div style={{ display: 'flex', gap: '0.35rem', fontSize: '0.72rem', fontWeight: 600 }}>
        {[
          { id: 'request', label: '1. Email' },
          { id: 'verify', label: '2. Verify OTP' },
          { id: 'reset', label: '3. New Password' },
        ].map((item) => {
          const active = step === item.id;
          return (
            <span
              key={item.id}
              style={{
                flex: 1,
                textAlign: 'center',
                padding: '0.32rem 0.4rem',
                borderRadius: 'var(--radius-sm)',
                border: `1px solid ${active ? 'var(--primary-500)' : 'var(--border-subtle)'}`,
                background: active ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-app)',
                color: active ? 'var(--primary-400, #818cf8)' : 'var(--text-muted)',
              }}
            >
              {item.label}
            </span>
          );
        })}
      </div>

      {error && (
        <div
          style={{
            padding: '0.6rem 0.75rem',
            borderRadius: 'var(--radius-md)',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#f87171',
            fontSize: '0.8rem',
          }}
        >
          {error}
        </div>
      )}

      {/* Persistent Session Timer Banner */}
      {currentEntry && (step === 'verify' || step === 'reset') && (
        <div
          style={{
            padding: '0.65rem 0.8rem',
            borderRadius: 'var(--radius-md)',
            background: expirySecondsLeft > 0 ? 'rgba(99, 102, 241, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            border: `1px solid ${expirySecondsLeft > 0 ? 'rgba(99, 102, 241, 0.3)' : 'rgba(239, 68, 68, 0.35)'}`,
            fontSize: '0.78rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.35rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}>
              <Clock size={14} />
              {expirySecondsLeft > 0 ? `OTP expires in ${formattedExpiry}` : 'OTP expired — resend required'}
            </span>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
              Session timer locked across reloads
            </span>
          </div>
          {currentEntry.devOtp && (
            <div style={{ fontSize: '0.76rem', color: '#fbbf24' }}>
              Dev Preview OTP (SMTP password not set in <code>.env</code>):{' '}
              <strong style={{ letterSpacing: '2px' }}>{currentEntry.devOtp}</strong>
            </div>
          )}
        </div>
      )}

      {step === 'request' && (
        <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Registered Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={emailPlaceholder}
              style={{ ...fieldStyle, marginTop: '0.3rem' }}
            />
          </div>

          <Button type="submit" variant="primary" isLoading={busy} icon={<Mail size={15} />}>
            Send 6-Digit OTP
          </Button>
        </form>
      )}

      {step === 'verify' && (
        <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Verification code for <strong>{email}</strong>
          </div>

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              6-Digit OTP Code
            </label>
            <input
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              style={{
                ...fieldStyle,
                marginTop: '0.3rem',
                textAlign: 'center',
                letterSpacing: '0.45rem',
                fontSize: '1.15rem',
                fontWeight: 700,
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button
              type="submit"
              variant="primary"
              isLoading={busy}
              disabled={expirySecondsLeft <= 0}
              icon={<ShieldCheck size={15} />}
              style={{ flex: 1 }}
            >
              Verify OTP
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy || resendSecondsLeft > 0}
              onClick={() => handleRequestOtp()}
              icon={<RefreshCw size={14} />}
            >
              {resendSecondsLeft > 0 ? `Resend in ${formattedResend}` : 'Resend OTP'}
            </Button>
          </div>

          <button
            type="button"
            onClick={() => {
              clearEmailSession();
              setOtp('');
              setError(null);
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '0.76rem',
              cursor: 'pointer',
              alignSelf: 'flex-start',
              padding: 0,
              textDecoration: 'underline',
            }}
          >
            Use a different email
          </button>
        </form>
      )}

      {step === 'reset' && (
        <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--success, #22c55e)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}>
            <CheckCircle2 size={15} />
            OTP verified for {email}. Set your new password below.
          </div>

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              New Password (min 8 chars)
            </label>
            <div style={{ position: 'relative', marginTop: '0.3rem' }}>
              <input
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                style={{ ...fieldStyle, paddingRight: '2.4rem' }}
              />
              <button
                type="button"
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowNewPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: '0.65rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  padding: 0,
                }}
              >
                {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Confirm New Password
            </label>
            <div style={{ position: 'relative', marginTop: '0.3rem' }}>
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                style={{ ...fieldStyle, paddingRight: '2.4rem' }}
              />
              <button
                type="button"
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowConfirmPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: '0.65rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  padding: 0,
                }}
              >
                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <Button type="submit" variant="primary" isLoading={busy} icon={<KeyRound size={15} />}>
            Save New Password
          </Button>
        </form>
      )}

      <button
        type="button"
        onClick={onBackToSignIn}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--text-secondary)',
          fontSize: '0.8rem',
          fontWeight: 600,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          alignSelf: 'flex-start',
          padding: 0,
          marginTop: '0.15rem',
        }}
      >
        <ArrowLeft size={14} />
        Back to Sign In
      </button>
    </div>
  );
};


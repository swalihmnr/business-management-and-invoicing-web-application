import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { ReceiptText, UserPlus, Eye, EyeOff, Mail, ShieldCheck, Clock, RefreshCw, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../../store/auth.store';
import { useLicenseStore } from '../../store/license.store';
import { apiClient } from '../../api/axios';
import { extractExactApiError } from '../../utils/apiError';
import { useOtpSessionTimer } from '../../hooks/useOtpSessionTimer';

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const {
    requestRegistrationOtp,
    verifyRegistrationOtp,
    registerLicensing,
    loginLicensing,
    loadLicenseStatus,
    loadPlans,
  } = useLicenseStore();

  const [step, setStep] = useState<'details' | 'verify'>('details');
  const [otpProvider, setOtpProvider] = useState<'licensing' | 'backend'>('licensing');

  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    currentEntry,
    expirySecondsLeft,
    resendSecondsLeft,
    formattedExpiry,
    formattedResend,
    startOrSyncSession,
    clearEmailSession,
  } = useOtpSessionTimer('register_email_otp');

  const validateDetails = (): { name: string; businessName: string; email: string } | null => {
    const trimmedName = name.trim();
    const trimmedBusiness = businessName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (trimmedName.length < 2 || !/[a-zA-Z]/.test(trimmedName)) {
      setError('Your name must be at least 2 characters and contain letters');
      return null;
    }
    if (trimmedBusiness.length < 2 || !/[a-zA-Z]/.test(trimmedBusiness)) {
      setError('Business name must be at least 2 characters and contain letters');
      return null;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address');
      return null;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return null;
    }
    if (password !== confirmPassword) {
      setError('Password and Confirm Password do not match.');
      return null;
    }
    return { name: trimmedName, businessName: trimmedBusiness, email: trimmedEmail };
  };

  const dispatchVerificationOtp = async (
    targetName: string,
    targetEmail: string,
    preferredProvider?: 'licensing' | 'backend'
  ) => {
    // Ensure backend does not already have this email before sending any OTP
    await apiClient.post('/auth/register/check-email', { email: targetEmail });

    if (preferredProvider !== 'backend') {
      try {
        const otpRes = await requestRegistrationOtp(targetName, targetEmail);
        setOtpProvider('licensing');
        startOrSyncSession(otpRes);
        return otpRes;
      } catch (licErr: any) {
        const code = licErr?.code;
        if (code === 'EMAIL_EXISTS') {
          const licLogin = await loginLicensing(targetEmail, password).catch(() => null);
          if (licLogin?.accessToken && licLogin.customer?.emailVerified) {
            return {
              email: targetEmail,
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
              resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
              serverNow: new Date().toISOString(),
              alreadyActive: true,
              deliveryMode: 'smtp' as const,
              directLicensingAccessToken: licLogin.accessToken,
            };
          }
          throw new Error(
            'This email already has a licensing account. Enter your existing licensing password or use a different email.'
          );
        }
        // Only fall back to backend OTP if licensing server is unreachable (network error without API code)
        if (code) {
          throw licErr;
        }
      }
    }

    const beRes = await apiClient.post('/auth/register/request-otp', {
      name: targetName,
      email: targetEmail,
    });
    const otpData = beRes.data.data;
    setOtpProvider('backend');
    startOrSyncSession(otpData);
    return otpData;
  };

  const handleRequestEmailVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validated = validateDetails();
    if (!validated) return;

    setIsLoading(true);
    try {
      const otpRes: any = await dispatchVerificationOtp(validated.name, validated.email);
      if (otpRes?.directLicensingAccessToken) {
        const res = await apiClient.post('/auth/register', {
          name: validated.name,
          businessName: validated.businessName,
          email: validated.email,
          password,
          licensingAccessToken: otpRes.directLicensingAccessToken,
        });
        const { accessToken, refreshToken, user, business } = res.data.data;
        clearEmailSession(validated.email);
        setAuth(
          {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            businessId: business?.id,
          },
          accessToken,
          refreshToken
        );
        await Promise.all([loadLicenseStatus(), loadPlans()]).catch(() => {});
        toast.success('Verified via existing licensing account! Business created and signed in.');
        navigate('/sales');
        return;
      }

      setOtp('');
      setStep('verify');
      if (otpRes.alreadyActive) {
        toast.info('Using your active verification code from this session.');
      } else if (otpRes.deliveryMode === 'smtp') {
        toast.success(`Verification OTP sent to ${validated.email}. Verify your email to create your account.`);
      } else {
        toast.success('Verification OTP generated. Verify your email to create your account.');
      }
    } catch (err: any) {
      const msg = extractExactApiError(err, err?.message || 'Unable to send verification OTP.');
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError(null);
    const validated = validateDetails();
    if (!validated) return;

    setIsLoading(true);
    try {
      const otpRes = await dispatchVerificationOtp(validated.name, validated.email, otpProvider);
      if (otpRes.alreadyActive) {
        toast.info('Please wait for the active resend cooldown timer.');
      } else {
        toast.success(`New verification OTP sent to ${validated.email}`);
      }
    } catch (err: any) {
      const msg = extractExactApiError(err, err?.message || 'Unable to resend verification OTP.');
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyAndCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validated = validateDetails();
    if (!validated) return;

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the 6-digit OTP sent to your email.');
      return;
    }

    setIsLoading(true);
    try {
      let backendPayload: Record<string, string> = {
        name: validated.name,
        businessName: validated.businessName,
        email: validated.email,
        password,
      };

      if (otpProvider === 'licensing') {
        const verified = await verifyRegistrationOtp(validated.email, cleanOtp);
        const licReg = await registerLicensing(validated.name, validated.email, password, {
          verificationToken: verified.verificationToken,
        });
        if (licReg?.accessToken) {
          backendPayload = {
            ...backendPayload,
            licensingAccessToken: licReg.accessToken,
          };
        } else {
          throw new Error('Could not complete licensing verification session');
        }
      } else {
        const verifyRes = await apiClient.post('/auth/register/verify-otp', {
          email: validated.email,
          otp: cleanOtp,
        });
        backendPayload = {
          ...backendPayload,
          verificationToken: verifyRes.data.data.verificationToken,
        };
      }

      const res = await apiClient.post('/auth/register', backendPayload);
      const { accessToken, refreshToken, user, business } = res.data.data;

      if (otpProvider === 'backend') {
        await loginLicensing(validated.email, password).catch(() => {});
      }

      clearEmailSession(validated.email);
      setAuth(
        {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          businessId: business?.id,
        },
        accessToken,
        refreshToken
      );

      await Promise.all([loadLicenseStatus(), loadPlans()]).catch(() => {});
      toast.success('Email verified! Your account is created and signed in.');
      navigate('/sales');
    } catch (err: any) {
      const msg = extractExactApiError(err, err?.message || 'Email verification or registration failed.');
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        background: 'radial-gradient(ellipse at top, #1a233b 0%, var(--bg-app) 70%)',
      }}
    >
      <div style={{ width: '100%', maxWidth: '440px' }}>
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: 'var(--radius-lg)',
              background: 'linear-gradient(135deg, var(--primary-500), var(--primary-700))',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              marginBottom: '0.75rem',
              boxShadow: '0 4px 14px rgba(99, 102, 241, 0.4)',
            }}
          >
            {step === 'verify' ? <ShieldCheck size={26} /> : <ReceiptText size={26} />}
          </div>
          <h2>{step === 'verify' ? 'Verify your email' : 'Create business account'}</h2>
          <p style={{ marginTop: '0.25rem' }}>
            {step === 'verify'
              ? 'Verify your email before your account is created'
              : 'Verify your email first to create your account'}
          </p>
        </div>

        <Card>
          {step === 'details' ? (
            <form onSubmit={handleRequestEmailVerification} style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <div
                style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(99, 102, 241, 0.1)',
                  border: '1px solid rgba(99, 102, 241, 0.3)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.5rem',
                }}
              >
                <Mail size={16} style={{ marginTop: '0.1rem', flexShrink: 0, color: 'var(--primary-500)' }} />
                <span>
                  Verify your email first with a 6-digit OTP before your account is created. Once verified, you will be signed in automatically without needing another verification in Subscription.
                </span>
              </div>

              {error && (
                <div
                  style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#f87171',
                    fontSize: '0.84rem',
                  }}
                >
                  <div>{error}</div>
                  {error.toLowerCase().includes('already exists') && (
                    <div style={{ marginTop: '0.4rem', fontSize: '0.8rem' }}>
                      This email already has a licensing account.{' '}
                      <Link to="/login" style={{ color: '#93c5fd', fontWeight: 600, textDecoration: 'underline' }}>
                        Sign in instead
                      </Link>
                      {' '}or ask an administrator to remove the previous account if you want to re-register fresh.
                    </div>
                  )}
                </div>
              )}

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Full Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="John Doe"
                  required
                  style={{
                    width: '100%',
                    marginTop: '0.35rem',
                    padding: '0.65rem 0.85rem',
                    background: 'var(--bg-app)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Business / Company Name</label>
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Acme Enterprises"
                  required
                  style={{
                    width: '100%',
                    marginTop: '0.35rem',
                    padding: '0.65rem 0.85rem',
                    background: 'var(--bg-app)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Email address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@business.com"
                  required
                  autoComplete="email"
                  style={{
                    width: '100%',
                    marginTop: '0.35rem',
                    padding: '0.65rem 0.85rem',
                    background: 'var(--bg-app)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Password (min. 8 characters)</label>
                <div style={{ position: 'relative', marginTop: '0.35rem' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    style={{
                      width: '100%',
                      padding: '0.65rem 2.5rem 0.65rem 0.85rem',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-md)',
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
                      right: '0.65rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: 0,
                    }}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Confirm Password</label>
                <div style={{ position: 'relative', marginTop: '0.35rem' }}>
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    style={{
                      width: '100%',
                      padding: '0.65rem 2.5rem 0.65rem 0.85rem',
                      background: 'var(--bg-app)',
                      border:
                        confirmPassword && confirmPassword !== password
                          ? '1px solid rgba(239, 68, 68, 0.7)'
                          : '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-md)',
                      color: 'var(--text-primary)',
                      boxSizing: 'border-box',
                    }}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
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
                      alignItems: 'center',
                      padding: 0,
                    }}
                  >
                    {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <Button type="submit" variant="primary" isLoading={isLoading} icon={<UserPlus size={16} />}>
                Verify Your Email
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyAndCreateAccount} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <div
                style={{
                  padding: '0.7rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  fontSize: '0.83rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <div>
                  <strong>Verify your email:</strong> Enter the 6-digit OTP sent to{' '}
                  <strong>{email.trim().toLowerCase()}</strong>.
                </div>
                <div style={{ marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem' }}>
                  <Clock size={14} color="var(--primary-500)" />
                  <span>
                    {expirySecondsLeft > 0
                      ? `OTP expires in ${formattedExpiry}`
                      : 'OTP expired — please resend a new code'}
                  </span>
                </div>
              </div>

              {currentEntry?.devOtp && (
                <div
                  style={{
                    padding: '0.55rem 0.8rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    fontSize: '0.8rem',
                  }}
                >
                  Dev Preview OTP: <strong>{currentEntry.devOtp}</strong>
                </div>
              )}

              {error && (
                <div
                  style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#f87171',
                    fontSize: '0.84rem',
                  }}
                >
                  <div>{error}</div>
                  {error.toLowerCase().includes('already exists') && (
                    <div style={{ marginTop: '0.4rem', fontSize: '0.8rem' }}>
                      This email already has a licensing account.{' '}
                      <Link to="/login" style={{ color: '#93c5fd', fontWeight: 600, textDecoration: 'underline' }}>
                        Sign in instead
                      </Link>
                      {' '}or ask an administrator to remove the previous account if you want to re-register fresh.
                    </div>
                  )}
                </div>
              )}

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>6-Digit Verification OTP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  required
                  style={{
                    width: '100%',
                    marginTop: '0.35rem',
                    padding: '0.7rem 0.85rem',
                    background: 'var(--bg-app)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--text-primary)',
                    fontSize: '1.1rem',
                    letterSpacing: '0.3rem',
                    textAlign: 'center',
                    fontWeight: 700,
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <Button type="submit" variant="primary" isLoading={isLoading} icon={<ShieldCheck size={16} />}>
                Verify Email &amp; Create Account
              </Button>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={<ArrowLeft size={14} />}
                  onClick={() => {
                    setError(null);
                    setStep('details');
                  }}
                >
                  Edit Details
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={<RefreshCw size={14} />}
                  disabled={resendSecondsLeft > 0 || isLoading}
                  onClick={handleResendOtp}
                >
                  {resendSecondsLeft > 0 ? `Resend in ${formattedResend}` : 'Resend OTP'}
                </Button>
              </div>
            </form>
          )}

          <div style={{ marginTop: '1.25rem', textAlign: 'center', fontSize: '0.85rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Already registered? </span>
            <Link to="/login" style={{ fontWeight: 500 }}>Sign in</Link>
          </div>
        </Card>
      </div>
    </div>
  );
};

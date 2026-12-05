import { create } from 'zustand';
import type { DesktopLicenseStatusDto } from '../types/desktop';
import { isDesktop } from '../utils/platform';
import { apiClient } from '../api/axios';

export interface PlanSummary {
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number;
  currency: string;
  billingInterval: string;
  features: {
    maxInvoices: number;
    advancedReports: boolean;
    customTemplates: boolean;
    multipleUsers: boolean;
    maxDevices: number;
  };
}

export interface PendingPlanRequest {
  id: string;
  status: string;
  billingInterval: string;
  requestNotes?: string;
  requestedAt: string;
  plan: { code: string; name: string } | null;
}

interface LicenseStoreState {
  status: DesktopLicenseStatusDto | null;
  plans: PlanSummary[];
  razorpayEnabled: boolean;
  pendingRequest: PendingPlanRequest | null;
  invoiceCount: number;
  backendEnforced: boolean;
  loading: boolean;
  error: string | null;
  initialized: boolean;
  loadLicenseStatus: () => Promise<void>;
  loadPlans: () => Promise<void>;
  syncNow: () => Promise<void>;
  activateTrial: (deviceLabel?: string) => Promise<void>;
  refreshLicense: () => Promise<void>;
  loginLicensing: (email: string, password: string) => Promise<{ customer?: any; accessToken?: string }>;
  requestRegistrationOtp: (name: string, email: string) => Promise<{
    email: string;
    expiresAt: string;
    resendAvailableAt: string;
    serverNow: string;
    alreadyActive: boolean;
    deliveryMode: 'smtp' | 'dev_preview';
    devOtp?: string;
  }>;
  verifyRegistrationOtp: (email: string, otp: string) => Promise<{
    verified: boolean;
    email: string;
    verificationToken: string;
    expiresAt: string;
  }>;
  registerLicensing: (
    name: string,
    email: string,
    password: string,
    verification?: { otp?: string; verificationToken?: string }
  ) => Promise<{ customer?: unknown; accessToken?: string }>;
  verifyEmail: (email: string, token: string) => Promise<void>;
  requestPasswordResetOtp: (email: string) => Promise<{
    email: string;
    expiresAt: string;
    resendAvailableAt: string;
    serverNow: string;
    alreadyActive: boolean;
    deliveryMode: 'smtp' | 'dev_preview';
    devOtp?: string;
  }>;
  verifyPasswordResetOtp: (email: string, otp: string) => Promise<{
    verified: boolean;
    email: string;
    resetToken: string;
    expiresAt: string;
  }>;
  resetPasswordWithOtp: (input: {
    email: string;
    otp?: string;
    resetToken?: string;
    newPassword: string;
  }) => Promise<{ reset: boolean }>;
  deactivateDevice: () => Promise<void>;
  logoutLicensing: () => Promise<void>;
  startCheckout: (planCode: string, billingInterval: 'month' | 'year') => Promise<{ checkoutUrl: string } | null>;
  requestPlanApproval: (planCode: string, billingInterval: 'month' | 'year', notes?: string) => Promise<void>;
  cancelSubscription: (reason?: string) => Promise<void>;
  hasFeature: (feature: 'advancedReports' | 'customTemplates' | 'multipleUsers') => boolean;
  canCreateInvoices: () => boolean;
}

const WEB_LIC_TOKEN_KEY = 'biz_web_lic_token';

function getLicensingApiBase(): string {
  const custom = import.meta.env.VITE_LICENSING_API_URL as string | undefined;
  if (custom) return `${custom.replace(/\/$/, '')}/api`;
  const host = typeof window !== 'undefined' && window.location.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
  return `http://${host}:6060/api`;
}

async function webLicensingFetch(path: string, init: RequestInit = {}) {
  const token = sessionStorage.getItem(WEB_LIC_TOKEN_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${getLicensingApiBase()}${path}`, {
    ...init,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `Licensing request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

const DEFAULT_WEB_ENTITLEMENTS = {
  canCreateInvoices: true,
  canAccessExistingData: true,
  features: {
    maxInvoices: -1,
    advancedReports: true,
    customTemplates: true,
    multipleUsers: true,
    maxDevices: 99,
  },
  mode: 'licensed',
};

let statusUnsubscribe: (() => void) | null = null;

export const useLicenseStore = create<LicenseStoreState>((set, get) => ({
  status: null,
  plans: [],
  razorpayEnabled: false,
  pendingRequest: null,
  invoiceCount: 0,
  backendEnforced: false,
  loading: false,
  error: null,
  initialized: false,

  loadLicenseStatus: async () => {
    set({ loading: true, error: null });
    try {
      // Query local backend entitlements + invoice count
      const beRes = await apiClient.get('/business/entitlements').catch(() => null);
      const beData = beRes?.data?.data;
      const invoiceCount = typeof beData?.invoiceCount === 'number' ? beData.invoiceCount : get().invoiceCount;
      const backendEnforced = Boolean(beData?.enforced);

      if (isDesktop() && window.licenseAPI) {
        if (!statusUnsubscribe && window.licenseAPI.onStatusChanged) {
          statusUnsubscribe = window.licenseAPI.onStatusChanged((nextStatus) => {
            set({ status: nextStatus, initialized: true });
          });
        }
        const res = await window.licenseAPI.getStatus();
        if (res.ok && res.data) {
          set({
            status: res.data,
            invoiceCount,
            backendEnforced,
            loading: false,
            initialized: true,
          });
          return;
        }
        set({
          error: res.error?.message || 'Failed to read desktop license status',
          invoiceCount,
          backendEnforced,
          loading: false,
          initialized: true,
        });
        return;
      }

      // Web app fallback: merge local backend enforcement + optional web licensing session
      const webToken = sessionStorage.getItem(WEB_LIC_TOKEN_KEY);
      let webSubSummary: any = null;
      if (webToken) {
        try {
          const subRes = await webLicensingFetch('/subscriptions/me');
          webSubSummary = subRes?.data ?? null;
        } catch {
          // ignore expired/offline web licensing token
        }
      }

      const activePlan = webSubSummary?.plan ?? (beData?.planCode ? { code: beData.planCode, name: beData.planCode, version: 1 } : null);
      const subStatus = webSubSummary?.subscription?.status ?? (beData?.enforced && beData?.valid === false ? 'expired' : 'active');
      const webEntitled = webSubSummary?.entitlement?.entitled ?? (beData?.enforced ? Boolean(beData?.valid) : true);
      let webLicensingAccount: { id?: string; name?: string; email: string; role?: string } | null = null;
      if (webToken) {
        try {
          const payloadB64 = webToken.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/');
          if (payloadB64) {
            const parsed = JSON.parse(atob(payloadB64));
            if (parsed?.email) {
              webLicensingAccount = {
                id: parsed.sub,
                email: String(parsed.email),
                role: parsed.role ? String(parsed.role) : undefined,
              };
            }
          }
        } catch {
          // ignore malformed token
        }
      }

      set({
        status: {
          licenseStatus: beData?.enforced && beData?.valid === false && !webEntitled ? 'expired' : webSubSummary?.subscription?.status === 'pending_approval' ? 'unlicensed' : 'active',
          subscriptionStatus: subStatus,
          deviceStatus: 'active',
          networkStatus: 'online',
          lastValidatedAt: new Date().toISOString(),
          revalidationDue: false,
          clockRollbackDetected: false,
          plan: activePlan ? { code: activePlan.code, name: activePlan.name, version: activePlan.version ?? 1 } : null,
          expiresAt: webSubSummary?.subscription?.paidThroughAt ?? null,
          offlineUntil: null,
          issuedAt: null,
          remainingDays: 0,
          device: null,
          secureStorage: {
            platform: 'web',
            provider: 'browser',
            backend: 'web',
            available: true,
          },
          entitlements: beData?.enforced
            ? {
                canCreateInvoices: Boolean(beData.valid),
                canAccessExistingData: true,
                features: beData.features,
                mode: beData.valid ? 'licensed' : 'read_only_expired',
                reason: beData.reason,
              }
            : webSubSummary?.entitlement
            ? {
                canCreateInvoices: Boolean(webSubSummary.entitlement.entitled),
                canAccessExistingData: true,
                features: webSubSummary.entitlement.features,
                mode: webSubSummary.entitlement.entitled ? 'licensed' : 'read_only_expired',
              }
            : DEFAULT_WEB_ENTITLEMENTS,
          authenticated: Boolean(webToken),
          licensingAccount: webLicensingAccount,
        },
        pendingRequest: webSubSummary?.pendingRequest ?? get().pendingRequest,
        razorpayEnabled: typeof webSubSummary?.razorpayEnabled === 'boolean' ? webSubSummary.razorpayEnabled : get().razorpayEnabled,
        invoiceCount,
        backendEnforced,
        loading: false,
        initialized: true,
      });
    } catch (err: any) {
      set({
        loading: false,
        initialized: true,
        error: err?.message || 'Unable to load license status',
      });
    }
  },

  loadPlans: async () => {
    if (isDesktop() && window.licenseAPI) {
      const [plansRes, modeRes, subRes] = await Promise.all([
        window.licenseAPI.getPlans(),
        window.licenseAPI.getPaymentMode().catch(() => null),
        window.licenseAPI.getSubscriptionOverview().catch(() => null),
      ]);
      set({
        plans: plansRes.ok && Array.isArray(plansRes.data) ? (plansRes.data as PlanSummary[]) : get().plans,
        razorpayEnabled: Boolean(
          subRes?.ok && subRes.data
            ? subRes.data.razorpayEnabled
            : modeRes?.ok && modeRes.data
            ? modeRes.data.razorpayEnabled
            : false
        ),
        pendingRequest: subRes?.ok && subRes.data ? subRes.data.pendingRequest : null,
      });
      return;
    }

    // Web browser fallback: fetch public plan catalog & payment mode from licensing-server
    try {
      const webToken = sessionStorage.getItem(WEB_LIC_TOKEN_KEY);
      const [plansResp, modeResp, subResp] = await Promise.all([
        webLicensingFetch('/plans'),
        webLicensingFetch('/subscriptions/payment-mode').catch(() => null),
        webToken ? webLicensingFetch('/subscriptions/me').catch(() => null) : Promise.resolve(null),
      ]);
      set({
        plans: Array.isArray(plansResp?.data) ? (plansResp.data as PlanSummary[]) : get().plans,
        razorpayEnabled: Boolean(subResp?.data?.razorpayEnabled ?? modeResp?.data?.razorpayEnabled ?? false),
        pendingRequest: subResp?.data?.pendingRequest ?? get().pendingRequest,
      });
    } catch {
      // Licensing server may be offline in standalone web mode
    }
  },

  syncNow: async () => {
    if (!isDesktop() || !window.licenseAPI) return;
    set({ loading: true, error: null });
    const res = await window.licenseAPI.syncNow();
    if (res.ok && res.data) {
      set({ status: res.data, loading: false });
      await Promise.all([get().loadLicenseStatus(), get().loadPlans()]).catch(() => {});
    } else {
      set({ loading: false, error: res.error?.message || 'Sync failed' });
    }
  },

  activateTrial: async (deviceLabel?: string) => {
    if (!isDesktop() || !window.licenseAPI) return;
    set({ loading: true, error: null });
    const res = await window.licenseAPI.activateTrial({ deviceLabel });
    if (res.ok && res.data) {
      set({ status: res.data, loading: false });
    } else {
      const msg = res.error?.message || 'Trial activation failed';
      set({ loading: false, error: msg });
      throw new Error(msg);
    }
  },

  refreshLicense: async () => {
    if (!isDesktop() || !window.licenseAPI) return;
    set({ loading: true, error: null });
    const res = await window.licenseAPI.refreshLicense();
    if (res.ok && res.data) {
      set({ status: res.data, loading: false });
      await Promise.all([get().loadLicenseStatus(), get().loadPlans()]).catch(() => {});
    } else {
      const msg = res.error?.message || 'License refresh failed';
      set({ loading: false, error: msg });
      throw new Error(msg);
    }
  },

  loginLicensing: async (email, password) => {
    set({ loading: true, error: null });
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.login({ email, password });
      set({ loading: false });
      if (!res.ok) throw new Error(res.error?.message || 'Sign in failed');
      await get().syncNow().catch(() => {});
      await Promise.all([get().loadLicenseStatus(), get().loadPlans()]).catch(() => {});
      return res.data ?? {};
    }
    try {
      const data = await webLicensingFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      sessionStorage.setItem(WEB_LIC_TOKEN_KEY, data.data.accessToken);
      set({ loading: false });
      await Promise.all([get().loadLicenseStatus(), get().loadPlans()]);
      return {
        customer: data?.data?.customer,
        accessToken: data?.data?.accessToken,
      };
    } catch (err: any) {
      set({ loading: false });
      throw err;
    }
  },

  requestRegistrationOtp: async (name, email) => {
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.requestRegistrationOtp({ name, email });
      if (!res.ok || !res.data) {
        const err = new Error(res.error?.message || 'Unable to send verification OTP') as Error & {
          code?: string;
        };
        err.code = res.error?.code;
        throw err;
      }
      return res.data;
    }
    const resp = await webLicensingFetch('/auth/register/request-otp', {
      method: 'POST',
      body: JSON.stringify({ name, email }),
    });
    return resp.data;
  },

  verifyRegistrationOtp: async (email, otp) => {
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.verifyRegistrationOtp({ email, otp });
      if (!res.ok || !res.data) {
        const err = new Error(res.error?.message || 'OTP verification failed') as Error & {
          code?: string;
        };
        err.code = res.error?.code;
        throw err;
      }
      return res.data;
    }
    const resp = await webLicensingFetch('/auth/register/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
    return resp.data;
  },

  registerLicensing: async (name, email, password, verification) => {
    set({ loading: true, error: null });
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.register({
        name,
        email,
        password,
        otp: verification?.otp,
        verificationToken: verification?.verificationToken,
      });
      set({ loading: false });
      if (!res.ok) {
        const err = new Error(res.error?.message || 'Registration failed') as Error & {
          code?: string;
        };
        err.code = res.error?.code;
        throw err;
      }
      await Promise.all([get().loadLicenseStatus(), get().loadPlans()]).catch(() => {});
      return res.data ?? {};
    }
    try {
      const data = await webLicensingFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          otp: verification?.otp,
          verificationToken: verification?.verificationToken,
        }),
      });
      if (data?.data?.accessToken) {
        sessionStorage.setItem(WEB_LIC_TOKEN_KEY, data.data.accessToken);
      }
      set({ loading: false });
      await Promise.all([get().loadLicenseStatus(), get().loadPlans()]).catch(() => {});
      return {
        customer: data?.data?.customer,
        accessToken: data?.data?.accessToken,
      };
    } catch (err: any) {
      set({ loading: false });
      throw err;
    }
  },

  verifyEmail: async (email, token) => {
    set({ loading: true, error: null });
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.verifyEmail({ email, token });
      set({ loading: false });
      if (!res.ok) throw new Error(res.error?.message || 'Verification failed');
      return;
    }
    try {
      await webLicensingFetch('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email, token }),
      });
      set({ loading: false });
    } catch (err: any) {
      set({ loading: false });
      throw err;
    }
  },

  requestPasswordResetOtp: async (email) => {
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.forgotPassword({ email });
      if (!res.ok || !res.data) {
        throw new Error(res.error?.message || 'Unable to send OTP');
      }
      return res.data;
    }
    const resp = await webLicensingFetch('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    return resp.data;
  },

  verifyPasswordResetOtp: async (email, otp) => {
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.verifyResetOtp({ email, otp });
      if (!res.ok || !res.data) {
        throw new Error(res.error?.message || 'OTP verification failed');
      }
      return res.data;
    }
    const resp = await webLicensingFetch('/auth/verify-reset-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
    return resp.data;
  },

  resetPasswordWithOtp: async (input) => {
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.resetPassword(input);
      if (!res.ok || !res.data) {
        throw new Error(res.error?.message || 'Password reset failed');
      }
      return res.data;
    }
    const resp = await webLicensingFetch('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return resp.data;
  },

  deactivateDevice: async () => {
    if (!isDesktop() || !window.licenseAPI) return;
    set({ loading: true, error: null });
    const res = await window.licenseAPI.deactivateDevice();
    set({ loading: false });
    if (!res.ok) throw new Error(res.error?.message || 'Device deactivation failed');
    await get().loadLicenseStatus();
  },

  logoutLicensing: async () => {
    if (isDesktop() && window.licenseAPI) {
      await window.licenseAPI.logout();
      await get().loadLicenseStatus();
      return;
    }
    sessionStorage.removeItem(WEB_LIC_TOKEN_KEY);
    set({ pendingRequest: null });
    await get().loadLicenseStatus();
  },

  startCheckout: async (planCode, billingInterval) => {
    set({ loading: true, error: null });
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.createCheckout({
        planCode,
        billingInterval,
        openInBrowser: true,
      });
      set({ loading: false });
      if (!res.ok || !res.data) {
        throw new Error(res.error?.message || 'Unable to initiate Razorpay checkout');
      }
      return { checkoutUrl: res.data.checkoutUrl };
    }
    try {
      const res = await webLicensingFetch('/subscriptions/checkout', {
        method: 'POST',
        body: JSON.stringify({ planCode, billingInterval }),
      });
      set({ loading: false });
      if (res?.data?.checkoutUrl) {
        window.open(res.data.checkoutUrl, '_blank', 'noopener');
        return { checkoutUrl: res.data.checkoutUrl };
      }
      return null;
    } catch (err: any) {
      set({ loading: false });
      throw err;
    }
  },

  requestPlanApproval: async (planCode, billingInterval, notes) => {
    set({ loading: true, error: null });
    if (isDesktop() && window.licenseAPI) {
      const res = await window.licenseAPI.requestPlanApproval({
        planCode,
        billingInterval,
        notes,
      });
      set({ loading: false });
      if (!res.ok) {
        throw new Error(res.error?.message || 'Unable to submit plan approval request');
      }
      if (res.data) {
        set({ pendingRequest: res.data as PendingPlanRequest });
      }
      await Promise.all([get().loadPlans(), get().loadLicenseStatus()]).catch(() => {});
      return;
    }
    try {
      const resp = await webLicensingFetch('/subscriptions/request-approval', {
        method: 'POST',
        body: JSON.stringify({ planCode, billingInterval, notes }),
      });
      set({ loading: false, ...(resp?.data ? { pendingRequest: resp.data as PendingPlanRequest } : {}) });
      await Promise.all([get().loadPlans(), get().loadLicenseStatus()]).catch(() => {});
    } catch (err: any) {
      set({ loading: false });
      throw err;
    }
  },

  cancelSubscription: async (reason) => {
    if (!isDesktop() || !window.licenseAPI) return;
    set({ loading: true, error: null });
    const res = await window.licenseAPI.cancelSubscription({ reason });
    set({ loading: false });
    if (!res.ok) {
      throw new Error(res.error?.message || 'Unable to cancel subscription');
    }
    await get().loadLicenseStatus();
  },

  hasFeature: (feature) => {
    const st = get().status;
    if (!st) return true; // Avoid flicker prior to initial hydration; backend still enforces
    return Boolean(st.entitlements?.features?.[feature]);
  },

  canCreateInvoices: () => {
    const st = get().status;
    if (!st) return true;
    if (!st.entitlements?.canCreateInvoices) return false;
    const maxInv = st.entitlements.features.maxInvoices;
    if (maxInv !== -1 && get().invoiceCount >= maxInv) return false;
    return true;
  },
}));


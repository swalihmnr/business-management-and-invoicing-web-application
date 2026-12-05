export interface DesktopIpcResult<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

export interface DesktopLicenseStatusDto {
  licenseStatus:
    | 'active'
    | 'expired'
    | 'revoked'
    | 'invalid'
    | 'offline_lease_expired'
    | 'clock_rollback_detected'
    | 'unlicensed';
  subscriptionStatus:
    | 'trialing'
    | 'active'
    | 'past_due'
    | 'cancelled'
    | 'expired'
    | 'revoked'
    | 'unlicensed'
    | 'unknown';
  deviceStatus: 'active' | 'deactivated' | 'revoked' | 'unregistered';
  networkStatus: 'online' | 'offline' | 'server_unreachable';
  lastValidatedAt: string | null;
  revalidationDue: boolean;
  clockRollbackDetected: boolean;
  plan: { code: string; name: string; version: number } | null;
  expiresAt: string | null;
  offlineUntil: string | null;
  issuedAt: string | null;
  remainingDays: number;
  device: {
    deviceId: string;
    platform: string;
    architecture: string;
  } | null;
  secureStorage: {
    platform: string;
    provider: string;
    backend: string;
    available: boolean;
    reason?: string;
  };
  entitlements: {
    canCreateInvoices: boolean;
    canAccessExistingData: boolean;
    features: {
      maxInvoices: number;
      advancedReports: boolean;
      customTemplates: boolean;
      multipleUsers: boolean;
      maxDevices: number;
    };
    mode: string;
    reason?: string;
  };
  authenticated: boolean;
  licensingAccount?: {
    id?: string;
    name?: string;
    email: string;
    role?: string;
  } | null;
  error?: string;
}

declare global {
  interface Window {
    bizDesktop?: {
      platform: string;
      arch?: string;
      getAppVersion: () => Promise<string>;
      getPaths: () => Promise<{ userData: string; logs: string }>;
    };
    licenseAPI?: {
      getStatus: () => Promise<DesktopIpcResult<DesktopLicenseStatusDto>>;
      requestRegistrationOtp: (payload: { name?: string; email: string }) => Promise<
        DesktopIpcResult<{
          email: string;
          expiresAt: string;
          resendAvailableAt: string;
          serverNow: string;
          alreadyActive: boolean;
          deliveryMode: 'smtp' | 'dev_preview';
          devOtp?: string;
        }>
      >;
      verifyRegistrationOtp: (payload: { email: string; otp: string }) => Promise<
        DesktopIpcResult<{
          verified: boolean;
          email: string;
          verificationToken: string;
          expiresAt: string;
        }>
      >;
      register: (payload: {
        name: string;
        email: string;
        password: string;
        otp?: string;
        verificationToken?: string;
      }) => Promise<DesktopIpcResult<{ customer?: unknown; accessToken?: string }>>;
      login: (payload: { email: string; password: string }) => Promise<
        DesktopIpcResult<{ customer?: { email?: string; emailVerified?: boolean }; accessToken?: string }>
      >;
      verifyEmail: (payload: { email: string; token: string }) => Promise<DesktopIpcResult<unknown>>;
      forgotPassword: (payload: { email: string }) => Promise<
        DesktopIpcResult<{
          email: string;
          expiresAt: string;
          resendAvailableAt: string;
          serverNow: string;
          alreadyActive: boolean;
          deliveryMode: 'smtp' | 'dev_preview';
          devOtp?: string;
        }>
      >;
      verifyResetOtp: (payload: { email: string; otp: string }) => Promise<
        DesktopIpcResult<{
          verified: boolean;
          email: string;
          resetToken: string;
          expiresAt: string;
        }>
      >;
      resetPassword: (payload: {
        email: string;
        otp?: string;
        resetToken?: string;
        newPassword: string;
      }) => Promise<DesktopIpcResult<{ reset: boolean }>>;
      resendVerification: () => Promise<DesktopIpcResult<unknown>>;
      activateTrial: (payload?: { deviceLabel?: string }) => Promise<DesktopIpcResult<DesktopLicenseStatusDto>>;
      refreshLicense: () => Promise<DesktopIpcResult<DesktopLicenseStatusDto>>;
      syncNow: () => Promise<DesktopIpcResult<DesktopLicenseStatusDto>>;
      onStatusChanged: (listener: (status: DesktopLicenseStatusDto) => void) => () => void;
      deactivateDevice: () => Promise<DesktopIpcResult<{ revokedLicenses: number }>>;
      logout: () => Promise<DesktopIpcResult<void>>;
      getPlans: () => Promise<DesktopIpcResult<unknown[]>>;
      createCheckout: (payload: {
        planCode: string;
        billingInterval?: 'month' | 'year';
        openInBrowser?: boolean;
      }) => Promise<
        DesktopIpcResult<{
          provider: 'razorpay';
          providerSubscriptionId: string;
          checkoutUrl: string;
        }>
      >;
      cancelSubscription: (payload?: { reason?: string }) => Promise<DesktopIpcResult<unknown>>;
      getPaymentMode: () => Promise<
        DesktopIpcResult<{ razorpayEnabled: boolean; mode: 'razorpay' | 'admin_approval' }>
      >;
      getSubscriptionOverview: () => Promise<
        DesktopIpcResult<{
          razorpayEnabled: boolean;
          pendingRequest: {
            id: string;
            status: string;
            billingInterval: string;
            requestNotes?: string;
            requestedAt: string;
            plan: { code: string; name: string } | null;
          } | null;
        }>
      >;
      requestPlanApproval: (payload: {
        planCode: string;
        billingInterval?: 'month' | 'year';
        notes?: string;
      }) => Promise<DesktopIpcResult<unknown>>;
    };
  }
}

export {};


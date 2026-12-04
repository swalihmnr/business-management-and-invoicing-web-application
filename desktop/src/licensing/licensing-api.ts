import { SignedLicenseEnvelope } from './license-verifier';
import { resolveLicensingApiUrl } from './licensing-config';

export interface LicensingApiCustomer {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  accountStatus: string;
  role: string;
}

export interface LicensingPlanInfo {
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

export interface ChallengeResponse {
  challengeId: string;
  nonce: string;
  purpose: 'register' | 'deactivate' | 'refresh' | 'trial';
  expiresAt: string;
}

export class LicensingApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'LicensingApiError';
  }
}

export class LicensingApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = resolveLicensingApiUrl(baseUrl);
  }

  private async request<T>(
    endpoint: string,
    options: {
      method?: string;
      body?: unknown;
      accessToken?: string;
      timeoutMs?: number;
    } = {}
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (options.accessToken) {
        headers['Authorization'] = `Bearer ${options.accessToken}`;
      }

      const res = await fetch(`${this.baseUrl}${endpoint}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const json = (await res.json()) as {
        success?: boolean;
        message?: string;
        code?: string;
        data?: T;
      };

      if (!res.ok || !json.success) {
        throw new LicensingApiError(
          res.status,
          json.code || 'API_ERROR',
          json.message || `Licensing server request failed (${res.status})`
        );
      }

      return json.data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  requestRegistrationOtp(input: { name?: string; email: string }) {
    return this.request<{
      email: string;
      expiresAt: string;
      resendAvailableAt: string;
      serverNow: string;
      alreadyActive: boolean;
      deliveryMode: 'smtp' | 'dev_preview';
      devOtp?: string;
    }>('/auth/register/request-otp', { method: 'POST', body: input });
  }

  verifyRegistrationOtp(input: { email: string; otp: string }) {
    return this.request<{
      verified: boolean;
      email: string;
      verificationToken: string;
      expiresAt: string;
    }>('/auth/register/verify-otp', { method: 'POST', body: input });
  }

  register(input: {
    name: string;
    email: string;
    password: string;
    otp?: string;
    verificationToken?: string;
  }) {
    return this.request<{
      customer: LicensingApiCustomer;
      accessToken: string;
      refreshToken: string;
    }>('/auth/register', { method: 'POST', body: input });
  }

  login(input: { email: string; password: string }) {
    return this.request<{
      customer: LicensingApiCustomer;
      accessToken: string;
      refreshToken: string;
    }>('/auth/login', { method: 'POST', body: input });
  }

  verifyEmail(input: { email: string; token: string }) {
    return this.request<{ customer: LicensingApiCustomer }>('/auth/verify-email', {
      method: 'POST',
      body: input,
    });
  }

  resendVerification(accessToken: string) {
    return this.request<{ alreadyVerified: boolean }>('/auth/resend-verification', {
      method: 'POST',
      accessToken,
    });
  }

  refreshAuthToken(refreshToken: string) {
    return this.request<{ accessToken: string; refreshToken: string }>('/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
    });
  }

  forgotPassword(email: string) {
    return this.request<{
      email: string;
      expiresAt: string;
      resendAvailableAt: string;
      serverNow: string;
      alreadyActive: boolean;
      deliveryMode: 'smtp' | 'dev_preview';
      devOtp?: string;
    }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  }

  verifyResetOtp(input: { email: string; otp: string }) {
    return this.request<{
      verified: boolean;
      email: string;
      resetToken: string;
      expiresAt: string;
    }>('/auth/verify-reset-otp', {
      method: 'POST',
      body: input,
    });
  }

  resetPassword(input: { email: string; otp?: string; resetToken?: string; newPassword: string }) {
    return this.request<{ reset: boolean }>('/auth/reset-password', {
      method: 'POST',
      body: input,
    });
  }

  getPlans() {
    return this.request<LicensingPlanInfo[]>('/plans');
  }

  getPublicKeys() {
    return this.request<{ activeKeyId: string; publicKeys: Record<string, string> }>(
      '/licensing/keys'
    );
  }

  requestChallenge(
    accessToken: string,
    input: { deviceId: string; purpose: 'register' | 'deactivate' | 'refresh' | 'trial' }
  ) {
    return this.request<ChallengeResponse>('/licensing/device/challenge', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }

  registerDevice(
    accessToken: string,
    input: {
      deviceId: string;
      devicePublicKey: string;
      installationId: string;
      platform: NodeJS.Platform;
      architecture: 'x64' | 'arm64' | 'ia32';
      applicationVersion: string;
      deviceLabel?: string;
      challengeId: string;
      signatureBase64: string;
    }
  ) {
    return this.request<{
      id: string;
      deviceId: string;
      status: string;
    }>('/licensing/device/register', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }

  activateTrial(
    accessToken: string,
    input: {
      deviceId: string;
      devicePublicKey: string;
      installationId: string;
      platform: NodeJS.Platform;
      architecture: 'x64' | 'arm64' | 'ia32';
      applicationVersion: string;
      deviceLabel?: string;
      challengeId: string;
      signatureBase64: string;
    }
  ) {
    return this.request<{
      trial: {
        id: string;
        status: string;
        startedAt: string;
        expiresAt: string;
        durationDays: number;
      };
      subscription: { id: string; status: string; paidThroughAt: string };
      signedLicense: SignedLicenseEnvelope;
      serverTime: string;
    }>('/licensing/trial/activate', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }

  getTrialStatus(accessToken: string) {
    return this.request<{
      hasTrial: boolean;
      eligible: boolean;
      status: string;
      expiresAt?: string;
      remainingDays?: number;
      isExpired?: boolean;
      serverTime: string;
    }>('/licensing/trial/status', { accessToken });
  }

  refreshLicense(
    accessToken: string,
    input: {
      deviceId: string;
      challengeId: string;
      signatureBase64: string;
      applicationVersion?: string;
    }
  ) {
    return this.request<{
      valid: boolean;
      signedLicense: SignedLicenseEnvelope;
      subscriptionStatus: string;
      deviceStatus: string;
      serverTime: string;
    }>('/licensing/refresh', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }

  validateLicense(
    accessToken: string,
    input: {
      deviceId: string;
      challengeId: string;
      signatureBase64: string;
      licenseId?: string;
      applicationVersion?: string;
    }
  ) {
    return this.request<{
      valid: boolean;
      licenseStatus: string;
      subscriptionStatus: string;
      deviceStatus: string;
      paidThroughAt?: string;
      plan?: { code: string; name: string } | null;
      reason?: string;
      serverTime: string;
    }>('/licensing/validate', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }

  deactivateDevice(
    accessToken: string,
    input: { deviceId: string; challengeId?: string; signatureBase64?: string }
  ) {
    return this.request<{ deviceId: string; status: string; revokedLicenses: number }>(
      '/licensing/device/deactivate',
      {
        method: 'POST',
        accessToken,
        body: input,
      }
    );
  }

  createCheckout(
    accessToken: string,
    input: { planCode: string; billingInterval: 'month' | 'year'; deviceId?: string }
  ) {
    return this.request<{
      provider: 'razorpay';
      providerSubscriptionId: string;
      checkoutUrl: string;
      keyId: string | null;
      plan: { code: string; name: string; billingInterval: string; amount: number; currency: string };
    }>('/subscriptions/checkout', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }

  cancelSubscription(accessToken: string, reason?: string) {
    return this.request<{
      id: string;
      status: string;
      autoRenew: boolean;
      paidThroughAt: string;
    }>('/subscriptions/cancel', {
      method: 'POST',
      accessToken,
      body: { reason },
    });
  }

  getPaymentMode() {
    return this.request<{ razorpayEnabled: boolean; mode: 'razorpay' | 'admin_approval' }>(
      '/subscriptions/payment-mode'
    );
  }

  getMySubscription(accessToken: string) {
    return this.request<{
      razorpayEnabled: boolean;
      pendingRequest: {
        id: string;
        status: string;
        billingInterval: string;
        requestNotes?: string;
        requestedAt: string;
        plan: { code: string; name: string } | null;
      } | null;
    }>('/subscriptions/me', { accessToken });
  }

  requestPlanApproval(
    accessToken: string,
    input: { planCode: string; billingInterval: 'month' | 'year'; notes?: string }
  ) {
    return this.request<{
      id: string;
      status: string;
      billingInterval: string;
      requestNotes?: string;
      requestedAt: string;
      plan: { code: string; name: string };
    }>('/subscriptions/request-approval', {
      method: 'POST',
      accessToken,
      body: input,
    });
  }
}


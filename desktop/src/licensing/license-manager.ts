import fs from 'fs';
import path from 'path';
import { PlatformManager } from '../platform/platform-manager';
import { SecureStorageProviderInfo } from '../platform/secure-storage.types';
import { ClockRollbackGuard } from './clock-guard';
import { DeviceIdentityManager, DeviceIdentityPublic } from './device-identity';
import { EffectiveEntitlements, evaluateEntitlements } from './entitlement-manager';
import {
  LicensePayload,
  SignedLicenseEnvelope,
  verifySignedLicense,
} from './license-verifier';
import { LicensingApiClient, LicensingApiError, LicensingPlanInfo } from './licensing-api';
import { TrialManager } from './trial-manager';

const ACCESS_TOKEN_KEY = 'bizinvoice.licensing.access_token';
const REFRESH_TOKEN_KEY = 'bizinvoice.licensing.refresh_token';
const SYNC_STATE_KEY = 'bizinvoice.licensing.sync_state_v1';

export const ONLINE_REVALIDATION_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const BACKGROUND_TICK_INTERVAL_MS = 60 * 1000;
export const ONLINE_HEARTBEAT_INTERVAL_MS = 60 * 1000;
const OFFLINE_LEASE_REFRESH_THRESHOLD_MS = 5 * 24 * 60 * 60 * 1000;

export type SubscriptionStatusView =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired'
  | 'revoked'
  | 'unlicensed'
  | 'unknown';

export type LicenseStatusView =
  | 'active'
  | 'expired'
  | 'revoked'
  | 'invalid'
  | 'offline_lease_expired'
  | 'clock_rollback_detected'
  | 'unlicensed';

export type DeviceStatusView = 'active' | 'deactivated' | 'revoked' | 'unregistered';
export type NetworkStatusView = 'online' | 'offline' | 'server_unreachable';

interface PersistedSyncState {
  lastValidatedAt: string | null;
  subscriptionStatus: SubscriptionStatusView;
  deviceStatus: DeviceStatusView;
  revokedLicenseIds: string[];
  revocationReason?: string;
  licensingAccount?: {
    id?: string;
    name?: string;
    email: string;
    role?: string;
  } | null;
}

export interface DesktopLicenseStatus {
  licenseStatus: LicenseStatusView;
  subscriptionStatus: SubscriptionStatusView;
  deviceStatus: DeviceStatusView;
  networkStatus: NetworkStatusView;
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
    platform: NodeJS.Platform;
    architecture: 'x64' | 'arm64' | 'ia32';
  } | null;
  secureStorage: SecureStorageProviderInfo;
  entitlements: EffectiveEntitlements;
  authenticated: boolean;
  licensingAccount?: {
    id?: string;
    name?: string;
    email: string;
    role?: string;
  } | null;
  error?: string;
}

export interface LicenseManagerTestHooks {
  getNow?: () => Date;
  getUptimeSec?: () => number;
  onStatusChanged?: (status: DesktopLicenseStatus) => void;
}

export class DesktopLicenseManager {
  private readonly api: LicensingApiClient;
  private readonly deviceIdentity: DeviceIdentityManager;
  private readonly trialManager: TrialManager;
  private readonly clockGuard: ClockRollbackGuard;
  private readonly cachedLicensePath: string;
  private readonly cachedKeysPath: string;
  private readonly revocationMarkerPath: string;
  private readonly getNow: () => Date;

  private cachedEnvelope: SignedLicenseEnvelope | null = null;
  private cachedRuntimePublicKeys: Record<string, string> = {};
  private networkStatus: NetworkStatusView = 'offline';
  private lastHeartbeatAtMs = 0;
  private syncTimer: NodeJS.Timeout | null = null;
  private syncInFlight: Promise<DesktopLicenseStatus> | null = null;
  private refreshInFlight: Promise<string> | null = null;
  private onStatusChanged?: (status: DesktopLicenseStatus) => void;

  private syncState: PersistedSyncState = {
    lastValidatedAt: null,
    subscriptionStatus: 'unlicensed',
    deviceStatus: 'unregistered',
    revokedLicenseIds: [],
  };

  constructor(
    private readonly platformManager: PlatformManager,
    private readonly applicationVersion: string,
    licensingApiUrl?: string,
    hooks?: LicenseManagerTestHooks
  ) {
    this.getNow = hooks?.getNow ?? (() => new Date());
    this.onStatusChanged = hooks?.onStatusChanged;
    this.api = new LicensingApiClient(licensingApiUrl);
    this.deviceIdentity = new DeviceIdentityManager(
      platformManager.paths.licenseDir,
      platformManager.secureStorage
    );
    this.trialManager = new TrialManager(this.api, this.deviceIdentity);
    this.clockGuard = new ClockRollbackGuard(
      platformManager.paths.licenseDir,
      platformManager.secureStorage,
      this.getNow,
      hooks?.getUptimeSec
    );
    this.cachedLicensePath = path.join(platformManager.paths.licenseDir, 'license.signed.json');
    this.cachedKeysPath = path.join(platformManager.paths.licenseDir, 'public-keys.cache.json');
    this.revocationMarkerPath = path.join(platformManager.paths.licenseDir, 'revocation-state.json');
  }

  setStatusListener(listener: (status: DesktopLicenseStatus) => void): void {
    this.onStatusChanged = listener;
  }

  async initialize(): Promise<DesktopLicenseStatus> {
    fs.mkdirSync(this.platformManager.paths.licenseDir, { recursive: true, mode: 0o700 });
    this.loadCachedPublicKeys();
    this.loadCachedLicense();
    await this.loadSyncState();
    return this.getStatus();
  }

  startBackgroundSync(intervalMs: number = BACKGROUND_TICK_INTERVAL_MS): void {
    this.stopBackgroundSync();
    void this.syncIfDue();
    this.syncTimer = setInterval(() => {
      void this.syncIfDue();
    }, intervalMs);
    this.syncTimer.unref?.();
  }

  stopBackgroundSync(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private async loadSyncState(): Promise<void> {
    if (!this.platformManager.secureStorage.isAvailable()) return;
    try {
      const raw = await this.platformManager.secureStorage.get(SYNC_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedSyncState>;
        this.syncState = {
          lastValidatedAt: parsed.lastValidatedAt ?? null,
          subscriptionStatus: parsed.subscriptionStatus ?? 'unlicensed',
          deviceStatus: parsed.deviceStatus ?? 'unregistered',
          revokedLicenseIds: Array.isArray(parsed.revokedLicenseIds) ? parsed.revokedLicenseIds : [],
          revocationReason: parsed.revocationReason,
          licensingAccount: parsed.licensingAccount ?? null,
        };
      }
    } catch {
      // keep defaults if unreadable
    }
  }

  private async saveSyncState(): Promise<void> {
    if (!this.platformManager.secureStorage.isAvailable()) return;
    await this.platformManager.secureStorage.set(SYNC_STATE_KEY, JSON.stringify(this.syncState));
  }

  private loadCachedPublicKeys(): void {
    if (!fs.existsSync(this.cachedKeysPath)) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.cachedKeysPath, 'utf8')) as Record<string, string>;
      if (data && typeof data === 'object') {
        this.cachedRuntimePublicKeys = data;
      }
    } catch {
      this.cachedRuntimePublicKeys = {};
    }
  }

  private saveCachedPublicKeys(keys: Record<string, string>): void {
    this.cachedRuntimePublicKeys = { ...this.cachedRuntimePublicKeys, ...keys };
    const tmp = `${this.cachedKeysPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.cachedRuntimePublicKeys, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.cachedKeysPath);
  }

  private loadCachedLicense(): void {
    if (!fs.existsSync(this.cachedLicensePath)) {
      this.cachedEnvelope = null;
      return;
    }
    try {
      this.cachedEnvelope = JSON.parse(
        fs.readFileSync(this.cachedLicensePath, 'utf8')
      ) as SignedLicenseEnvelope;
    } catch {
      this.cachedEnvelope = null;
    }
  }

  private saveCachedLicense(envelope: SignedLicenseEnvelope): void {
    this.cachedEnvelope = envelope;
    this.clearRevocationMarker();
    const tmp = `${this.cachedLicensePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(envelope, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.cachedLicensePath);
  }

  private removeCachedLicenseFile(): void {
    this.cachedEnvelope = null;
    if (fs.existsSync(this.cachedLicensePath)) {
      fs.unlinkSync(this.cachedLicensePath);
    }
  }

  private writeRevocationMarker(reason: string): void {
    try {
      const tmp = `${this.revocationMarkerPath}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ reason, revokedAt: this.getNow().toISOString() }, null, 2),
        { mode: 0o600 }
      );
      fs.renameSync(tmp, this.revocationMarkerPath);
    } catch {
      // ignore disk errors for secondary revocation marker
    }
  }

  private clearRevocationMarker(): void {
    if (fs.existsSync(this.revocationMarkerPath)) {
      fs.unlinkSync(this.revocationMarkerPath);
    }
  }

  private async markRevokedAndNotify(reason: string, deviceStatus: DeviceStatusView = 'revoked'): Promise<DesktopLicenseStatus> {
    const revokedId = this.cachedEnvelope?.payload?.licenseId;
    if (revokedId && !this.syncState.revokedLicenseIds.includes(revokedId)) {
      this.syncState.revokedLicenseIds.push(revokedId);
    }
    this.syncState.deviceStatus = deviceStatus;
    this.syncState.subscriptionStatus = deviceStatus === 'deactivated' ? 'expired' : 'revoked';
    this.syncState.revocationReason = reason;
    this.removeCachedLicenseFile();
    this.writeRevocationMarker(reason);
    await this.saveSyncState();

    const status = await this.getStatus();
    this.onStatusChanged?.(status);
    return status;
  }

  private resetSessionStateForAccount(targetCustomerId?: string): void {
    const cachedCustomerId = this.cachedEnvelope?.payload?.customerId;
    if (!targetCustomerId || !cachedCustomerId || cachedCustomerId !== targetCustomerId) {
      this.removeCachedLicenseFile();
      this.clearRevocationMarker();
      this.lastHeartbeatAtMs = 0;
      this.syncState.lastValidatedAt = null;
      this.syncState.subscriptionStatus = 'unlicensed';
      this.syncState.deviceStatus = 'unregistered';
      this.syncState.revokedLicenseIds = [];
      this.syncState.revocationReason = undefined;
    }
  }

  private async saveAuthTokens(accessToken: string, refreshToken: string): Promise<void> {
    await this.platformManager.secureStorage.set(ACCESS_TOKEN_KEY, accessToken);
    await this.platformManager.secureStorage.set(REFRESH_TOKEN_KEY, refreshToken);
  }

  private decodeJwtIdentity(
    token: string
  ): { id?: string; name?: string; email: string; role?: string } | null {
    try {
      const segment = token.split('.')[1];
      if (!segment) return null;
      const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
      if (!parsed?.email) return null;
      return {
        id: typeof parsed.sub === 'string' ? parsed.sub : undefined,
        email: String(parsed.email),
        role: typeof parsed.role === 'string' ? parsed.role : undefined,
      };
    } catch {
      return null;
    }
  }

  private async refreshAccessToken(refreshToken: string): Promise<string> {
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.api
        .refreshAuthToken(refreshToken)
        .then(async (tokens) => {
          await this.saveAuthTokens(tokens.accessToken, tokens.refreshToken);
          return tokens.accessToken;
        })
        .catch(async (err) => {
          if (err instanceof LicensingApiError && err.statusCode === 401) {
            await this.platformManager.secureStorage.delete(ACCESS_TOKEN_KEY).catch(() => {});
            await this.platformManager.secureStorage.delete(REFRESH_TOKEN_KEY).catch(() => {});
            this.syncState.licensingAccount = null;
            await this.saveSyncState().catch(() => {});
          }
          throw err;
        })
        .finally(() => {
          this.refreshInFlight = null;
        });
    }
    return this.refreshInFlight;
  }

  private async getValidAccessToken(): Promise<string> {
    const access = await this.platformManager.secureStorage.get(ACCESS_TOKEN_KEY);
    if (access) return access;
    const refresh = await this.platformManager.secureStorage.get(REFRESH_TOKEN_KEY);
    if (!refresh) {
      throw new Error('Not signed into licensing account');
    }
    return this.refreshAccessToken(refresh);
  }

  private async withAutoRefresh<T>(fn: (accessToken: string) => Promise<T>): Promise<T> {
    const accessToken = await this.getValidAccessToken();
    try {
      return await fn(accessToken);
    } catch (err) {
      if (err instanceof LicensingApiError && err.statusCode === 401) {
        const refresh = await this.platformManager.secureStorage.get(REFRESH_TOKEN_KEY);
        if (!refresh) throw err;
        const freshToken = await this.refreshAccessToken(refresh);
        return fn(freshToken);
      }
      throw err;
    }
  }

  private isRevalidationDue(nowMs: number, offlineUntilIso?: string): boolean {
    if (!this.syncState.lastValidatedAt) return true;
    const lastMs = Date.parse(this.syncState.lastValidatedAt);
    if (!Number.isFinite(lastMs)) return true;
    if (nowMs - lastMs >= ONLINE_REVALIDATION_INTERVAL_MS) return true;

    if (offlineUntilIso) {
      const offlineMs = Date.parse(offlineUntilIso);
      if (Number.isFinite(offlineMs) && offlineMs - nowMs <= OFFLINE_LEASE_REFRESH_THRESHOLD_MS) {
        return true;
      }
    }
    return false;
  }

  async getStatus(): Promise<DesktopLicenseStatus> {
    const now = this.getNow();
    const nowMs = now.getTime();
    const storageInfo = this.platformManager.secureStorage.getProviderInfo();
    let identity: DeviceIdentityPublic | null = null;
    let authenticated = false;
    let licensingAccount: { id?: string; name?: string; email: string; role?: string } | null = null;

    if (!storageInfo.available) {
      return {
        licenseStatus: 'invalid',
        subscriptionStatus: this.syncState.subscriptionStatus,
        deviceStatus: this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: false,
        clockRollbackDetected: false,
        plan: null,
        expiresAt: null,
        offlineUntil: null,
        issuedAt: null,
        remainingDays: 0,
        device: null,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, 'SECURE_STORAGE_UNAVAILABLE'),
        authenticated: false,
        error: storageInfo.reason,
      };
    }

    try {
      identity = await this.deviceIdentity.getOrCreateIdentity();
      const accessToken = await this.platformManager.secureStorage.get(ACCESS_TOKEN_KEY);
      authenticated = Boolean(accessToken);
      if (authenticated) {
        licensingAccount =
          this.syncState.licensingAccount ?? (accessToken ? this.decodeJwtIdentity(accessToken) : null);
      }
    } catch (err) {
      return {
        licenseStatus: 'invalid',
        subscriptionStatus: this.syncState.subscriptionStatus,
        deviceStatus: this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: false,
        clockRollbackDetected: false,
        plan: null,
        expiresAt: null,
        offlineUntil: null,
        issuedAt: null,
        remainingDays: 0,
        device: null,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, 'SECURE_STORAGE_ERROR'),
        authenticated: false,
        error: err instanceof Error ? err.message : 'Failed to initialize device identity',
      };
    }

    const baseDevice = {
      deviceId: identity.deviceId,
      platform: this.platformManager.platform,
      architecture: this.platformManager.architecture,
    };

    if (this.syncState.deviceStatus === 'revoked' || this.syncState.subscriptionStatus === 'revoked') {
      return {
        licenseStatus: 'revoked',
        subscriptionStatus: this.syncState.subscriptionStatus,
        deviceStatus: this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: true,
        clockRollbackDetected: false,
        plan: null,
        expiresAt: null,
        offlineUntil: null,
        issuedAt: null,
        remainingDays: 0,
        device: baseDevice,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, 'LICENSE_REVOKED'),
        authenticated,
        licensingAccount,
        error: this.syncState.revocationReason || 'Your account or license has been suspended or revoked',
      };
    }

    if (
      authenticated &&
      licensingAccount?.id &&
      this.cachedEnvelope?.payload?.customerId &&
      this.cachedEnvelope.payload.customerId !== licensingAccount.id
    ) {
      this.resetSessionStateForAccount(licensingAccount.id);
    }

    if (!this.cachedEnvelope) {
      return {
        licenseStatus: 'unlicensed',
        subscriptionStatus: this.syncState.subscriptionStatus,
        deviceStatus:
          this.syncState.deviceStatus === 'unregistered' ? 'unregistered' : this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: false,
        clockRollbackDetected: false,
        plan: null,
        expiresAt: null,
        offlineUntil: null,
        issuedAt: null,
        remainingDays: 0,
        device: baseDevice,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, 'UNLICENSED'),
        authenticated,
        licensingAccount,
      };
    }

    const verification = verifySignedLicense(this.cachedEnvelope, {
      expectedDeviceId: identity.deviceId,
      now,
      publicKeysOverride: this.cachedRuntimePublicKeys,
    });

    const payload: LicensePayload | undefined = verification.payload;

    if (payload && this.syncState.revokedLicenseIds.includes(payload.licenseId)) {
      return {
        licenseStatus: 'revoked',
        subscriptionStatus: 'revoked',
        deviceStatus: this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: true,
        clockRollbackDetected: false,
        plan: payload.plan,
        expiresAt: payload.expiresAt,
        offlineUntil: payload.offlineUntil,
        issuedAt: payload.issuedAt,
        remainingDays: 0,
        device: baseDevice,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, 'LICENSE_REVOKED'),
        authenticated,
        error: this.syncState.revocationReason || 'License has been revoked',
      };
    }

    const clockCheck = await this.clockGuard.checkAndAdvance(payload?.issuedAt);
    if (clockCheck.rollbackDetected) {
      return {
        licenseStatus: 'clock_rollback_detected',
        subscriptionStatus: this.syncState.subscriptionStatus,
        deviceStatus: this.syncState.deviceStatus === 'unregistered' ? 'active' : this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: true,
        clockRollbackDetected: true,
        plan: payload?.plan ?? null,
        expiresAt: payload?.expiresAt ?? null,
        offlineUntil: payload?.offlineUntil ?? null,
        issuedAt: payload?.issuedAt ?? null,
        remainingDays: 0,
        device: baseDevice,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, 'CLOCK_ROLLBACK_DETECTED'),
        authenticated,
        error: clockCheck.reason || 'Clock manipulation detected; connect online to re-sync',
      };
    }

    if (!verification.valid || !payload) {
      const mappedStatus: LicenseStatusView =
        verification.reason === 'LICENSE_EXPIRED'
          ? 'expired'
          : verification.reason === 'OFFLINE_LEASE_EXPIRED'
          ? 'offline_lease_expired'
          : 'invalid';

      const subStatus: SubscriptionStatusView =
        verification.reason === 'LICENSE_EXPIRED' ? 'expired' : this.syncState.subscriptionStatus;

      return {
        licenseStatus: mappedStatus,
        subscriptionStatus: subStatus,
        deviceStatus: this.syncState.deviceStatus === 'unregistered' ? 'active' : this.syncState.deviceStatus,
        networkStatus: this.networkStatus,
        lastValidatedAt: this.syncState.lastValidatedAt,
        revalidationDue: true,
        clockRollbackDetected: false,
        plan: payload?.plan ?? null,
        expiresAt: payload?.expiresAt ?? null,
        offlineUntil: payload?.offlineUntil ?? null,
        issuedAt: payload?.issuedAt ?? null,
        remainingDays: 0,
        device: baseDevice,
        secureStorage: storageInfo,
        entitlements: evaluateEntitlements(null, verification.reason),
        authenticated,
        error: verification.message,
      };
    }

    const msLeft = Math.max(0, Date.parse(payload.expiresAt) - nowMs);
    const remainingDays = Math.ceil(msLeft / (24 * 60 * 60 * 1000));
    const derivedSubStatus: SubscriptionStatusView =
      this.syncState.subscriptionStatus !== 'unlicensed' && this.syncState.subscriptionStatus !== 'unknown'
        ? this.syncState.subscriptionStatus
        : payload.plan.code === 'trial'
        ? 'trialing'
        : 'active';

    return {
      licenseStatus: 'active',
      subscriptionStatus: derivedSubStatus,
      deviceStatus: this.syncState.deviceStatus === 'unregistered' ? 'active' : this.syncState.deviceStatus,
      networkStatus: this.networkStatus,
      lastValidatedAt: this.syncState.lastValidatedAt,
      revalidationDue: this.isRevalidationDue(nowMs, payload.offlineUntil),
      clockRollbackDetected: false,
      plan: payload.plan,
      expiresAt: payload.expiresAt,
      offlineUntil: payload.offlineUntil,
      issuedAt: payload.issuedAt,
      remainingDays,
      device: baseDevice,
      secureStorage: storageInfo,
      entitlements: evaluateEntitlements(payload),
      authenticated,
      licensingAccount,
    };
  }

  private isNetworkFailure(err: unknown): boolean {
    if (err instanceof LicensingApiError) {
      return err.statusCode >= 500;
    }
    return err instanceof Error;
  }

  async syncIfDue(maxHeartbeatAgeMs: number = ONLINE_HEARTBEAT_INTERVAL_MS): Promise<DesktopLicenseStatus> {
    const current = await this.getStatus();
    if (!current.authenticated) {
      return current;
    }
    const nowMs = this.getNow().getTime();
    const heartbeatDue =
      this.lastHeartbeatAtMs === 0 || Math.abs(nowMs - this.lastHeartbeatAtMs) >= maxHeartbeatAgeMs;
    if (this.cachedEnvelope && !current.revalidationDue && current.licenseStatus === 'active' && !heartbeatDue) {
      return current;
    }
    return this.syncWithServer(false);
  }

  private async ensureDeviceRegistered(): Promise<DeviceIdentityPublic> {
    const identity = await this.deviceIdentity.getOrCreateIdentity();
    await this.withAutoRefresh(async (token) => {
      const challenge = await this.api.requestChallenge(token, {
        deviceId: identity.deviceId,
        purpose: 'register',
      });
      const signatureBase64 = await this.deviceIdentity.signChallenge({
        challengeId: challenge.challengeId,
        deviceId: identity.deviceId,
        nonce: challenge.nonce,
        purpose: 'register',
      });
      return this.api.registerDevice(token, {
        deviceId: identity.deviceId,
        devicePublicKey: identity.devicePublicKey,
        installationId: identity.installationId,
        platform: this.platformManager.platform,
        architecture: this.platformManager.architecture,
        applicationVersion: this.applicationVersion,
        deviceLabel: this.platformManager.hostname,
        challengeId: challenge.challengeId,
        signatureBase64,
      });
    });
    return identity;
  }

  async syncWithServer(forceRefresh = false): Promise<DesktopLicenseStatus> {
    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    this.syncInFlight = (async () => {
      try {
        const hasAuth =
          this.platformManager.secureStorage.isAvailable() &&
          Boolean(
            (await this.platformManager.secureStorage.get(ACCESS_TOKEN_KEY)) ||
              (await this.platformManager.secureStorage.get(REFRESH_TOKEN_KEY))
          );

        if (!hasAuth) {
          return this.getStatus();
        }

        await this.syncPublicKeys();
        const identity = await this.deviceIdentity.getOrCreateIdentity();

        const validateCurrentDevice = () =>
          this.withAutoRefresh(async (token) => {
            const challenge = await this.api.requestChallenge(token, {
              deviceId: identity.deviceId,
              purpose: 'refresh',
            });
            const signatureBase64 = await this.deviceIdentity.signChallenge({
              challengeId: challenge.challengeId,
              deviceId: identity.deviceId,
              nonce: challenge.nonce,
              purpose: 'refresh',
            });
            const activeCustomerId = this.syncState.licensingAccount?.id;
            const cachedMatchesAccount =
              !activeCustomerId ||
              this.cachedEnvelope?.payload?.customerId === activeCustomerId;
            return this.api.validateLicense(token, {
              deviceId: identity.deviceId,
              challengeId: challenge.challengeId,
              signatureBase64,
              licenseId: cachedMatchesAccount ? this.cachedEnvelope?.payload?.licenseId : undefined,
              applicationVersion: this.applicationVersion,
            });
          });

        let validation;
        try {
          validation = await validateCurrentDevice();
        } catch (err) {
          if (err instanceof LicensingApiError && err.code === 'DEVICE_NOT_FOUND') {
            await this.ensureDeviceRegistered();
            validation = await validateCurrentDevice();
          } else {
            throw err;
          }
        }

        this.networkStatus = 'online';
        this.lastHeartbeatAtMs = this.getNow().getTime();
        if (validation.serverTime) {
          await this.clockGuard.recordServerValidation(validation.serverTime);
        }

        this.syncState.lastValidatedAt = validation.serverTime || this.getNow().toISOString();
        this.syncState.deviceStatus = (validation.deviceStatus as DeviceStatusView) || 'active';

        if (
          validation.licenseStatus === 'revoked' ||
          validation.deviceStatus === 'revoked' ||
          validation.deviceStatus === 'deactivated'
        ) {
          const reason =
            validation.reason?.trim() ||
            (validation.deviceStatus === 'deactivated'
              ? 'This device was deactivated.'
              : 'Your account or license has been suspended or revoked by the administrator.');
          return this.markRevokedAndNotify(
            reason,
            (validation.deviceStatus as DeviceStatusView) || 'revoked'
          );
        }

        const prevSubStatus = this.syncState.subscriptionStatus;
        this.syncState.subscriptionStatus =
          (validation.subscriptionStatus as SubscriptionStatusView) || 'active';
        if (validation.valid) {
          this.syncState.revocationReason = undefined;
          this.syncState.revokedLicenseIds = [];
          this.clearRevocationMarker();
        }

        if (!validation.valid) {
          if (validation.licenseStatus === 'not_found') {
            this.removeCachedLicenseFile();
            try {
              await this.refreshLicenseInternal();
              const recoveredStatus = await this.getStatus();
              this.onStatusChanged?.(recoveredStatus);
              return recoveredStatus;
            } catch {
              this.syncState.subscriptionStatus = 'unlicensed';
            }
          }
          await this.saveSyncState();
          const status = await this.getStatus();
          this.onStatusChanged?.(status);
          return status;
        }

        const nowMs = this.getNow().getTime();
        const currentOfflineMs = this.cachedEnvelope?.payload?.offlineUntil
          ? Date.parse(this.cachedEnvelope.payload.offlineUntil)
          : 0;
        const cachedPlanCode = this.cachedEnvelope?.payload?.plan?.code;
        const planChanged = Boolean(
          validation.plan?.code && cachedPlanCode && cachedPlanCode !== validation.plan.code
        );
        const serverExpiryMs = validation.paidThroughAt ? Date.parse(validation.paidThroughAt) : NaN;
        const cachedExpiryMs = this.cachedEnvelope?.payload?.expiresAt
          ? Date.parse(this.cachedEnvelope.payload.expiresAt)
          : NaN;
        const expiryChanged =
          Number.isFinite(serverExpiryMs) &&
          Number.isFinite(cachedExpiryMs) &&
          Math.abs(serverExpiryMs - cachedExpiryMs) > 60_000;
        const subStatusChanged =
          Boolean(this.cachedEnvelope) && prevSubStatus !== this.syncState.subscriptionStatus;

        const needsRefresh =
          forceRefresh ||
          !this.cachedEnvelope ||
          planChanged ||
          expiryChanged ||
          subStatusChanged ||
          currentOfflineMs - nowMs <= OFFLINE_LEASE_REFRESH_THRESHOLD_MS;

        if (needsRefresh) {
          await this.refreshLicenseInternal();
        } else {
          await this.saveSyncState();
        }

        const updatedStatus = await this.getStatus();
        this.onStatusChanged?.(updatedStatus);
        return updatedStatus;
      } catch (err) {
        if (
          err instanceof LicensingApiError &&
          (err.code === 'ACCOUNT_DISABLED' || err.code === 'DEVICE_INACTIVE' || err.statusCode === 403)
        ) {
          this.networkStatus = 'online';
          this.lastHeartbeatAtMs = this.getNow().getTime();
          return this.markRevokedAndNotify(
            err.message || 'Your account or device has been suspended by the administrator.',
            err.code === 'DEVICE_INACTIVE' ? 'revoked' : this.syncState.deviceStatus
          );
        }
        if (this.isNetworkFailure(err)) {
          this.networkStatus =
            err instanceof LicensingApiError ? 'server_unreachable' : 'offline';
          return this.getStatus();
        }
        throw err;
      } finally {
        this.syncInFlight = null;
      }
    })();

    return this.syncInFlight;
  }

  private async refreshLicenseInternal(): Promise<void> {
    const identity = await this.deviceIdentity.getOrCreateIdentity();
    const res = await this.withAutoRefresh(async (token) => {
      const challenge = await this.api.requestChallenge(token, {
        deviceId: identity.deviceId,
        purpose: 'refresh',
      });
      const signatureBase64 = await this.deviceIdentity.signChallenge({
        challengeId: challenge.challengeId,
        deviceId: identity.deviceId,
        nonce: challenge.nonce,
        purpose: 'refresh',
      });
      return this.api.refreshLicense(token, {
        deviceId: identity.deviceId,
        challengeId: challenge.challengeId,
        signatureBase64,
        applicationVersion: this.applicationVersion,
      });
    });

    this.networkStatus = 'online';
    if (res.serverTime) {
      await this.clockGuard.recordServerValidation(res.serverTime);
    }
    this.syncState.lastValidatedAt = res.serverTime || this.getNow().toISOString();
    this.syncState.subscriptionStatus =
      (res.subscriptionStatus as SubscriptionStatusView) || 'active';
    this.syncState.deviceStatus = (res.deviceStatus as DeviceStatusView) || 'active';
    this.syncState.revocationReason = undefined;
    this.saveCachedLicense(res.signedLicense);
    await this.saveSyncState();
  }

  async requestRegistrationOtp(input: { name?: string; email: string }) {
    const res = await this.api.requestRegistrationOtp(input);
    this.networkStatus = 'online';
    return res;
  }

  async verifyRegistrationOtp(input: { email: string; otp: string }) {
    const res = await this.api.verifyRegistrationOtp(input);
    this.networkStatus = 'online';
    return res;
  }

  async registerAccount(input: {
    name: string;
    email: string;
    password: string;
    otp?: string;
    verificationToken?: string;
  }) {
    const res = await this.api.register(input);
    this.networkStatus = 'online';
    this.resetSessionStateForAccount(res.customer.id);
    this.syncState.licensingAccount = {
      id: res.customer.id,
      name: res.customer.name,
      email: res.customer.email,
      role: res.customer.role,
    };
    await this.saveAuthTokens(res.accessToken, res.refreshToken);
    await this.saveSyncState();
    return { customer: res.customer, accessToken: res.accessToken };
  }

  async loginAccount(input: { email: string; password: string }) {
    const res = await this.api.login(input);
    this.networkStatus = 'online';
    this.resetSessionStateForAccount(res.customer.id);
    this.syncState.licensingAccount = {
      id: res.customer.id,
      name: res.customer.name,
      email: res.customer.email,
      role: res.customer.role,
    };
    await this.saveAuthTokens(res.accessToken, res.refreshToken);
    await this.saveSyncState();
    await this.syncWithServer(true).catch(() => {});
    return { customer: res.customer, accessToken: res.accessToken };
  }

  async verifyEmail(input: { email: string; token: string }) {
    const res = await this.api.verifyEmail(input);
    this.networkStatus = 'online';
    return res;
  }

  async requestPasswordResetOtp(email: string) {
    const res = await this.api.forgotPassword(email);
    this.networkStatus = 'online';
    return res;
  }

  async verifyPasswordResetOtp(input: { email: string; otp: string }) {
    const res = await this.api.verifyResetOtp(input);
    this.networkStatus = 'online';
    return res;
  }

  async resetPasswordWithOtp(input: {
    email: string;
    otp?: string;
    resetToken?: string;
    newPassword: string;
  }) {
    const res = await this.api.resetPassword(input);
    this.networkStatus = 'online';
    return res;
  }

  async resendVerification() {
    return this.withAutoRefresh((token) => this.api.resendVerification(token));
  }

  async syncPublicKeys(): Promise<void> {
    const res = await this.api.getPublicKeys();
    this.saveCachedPublicKeys(res.publicKeys);
  }

  async activateTrial(deviceLabel?: string): Promise<DesktopLicenseStatus> {
    await this.syncPublicKeys();
    const res = await this.withAutoRefresh((token) =>
      this.trialManager.activateOnlineTrial({
        accessToken: token,
        platform: this.platformManager.platform,
        architecture: this.platformManager.architecture,
        applicationVersion: this.applicationVersion,
        deviceLabel: deviceLabel || this.platformManager.hostname,
      })
    );

    this.networkStatus = 'online';
    if (res.serverTime) {
      await this.clockGuard.recordServerValidation(res.serverTime);
    }
    this.syncState.lastValidatedAt = res.serverTime || this.getNow().toISOString();
    this.syncState.subscriptionStatus = 'trialing';
    this.syncState.deviceStatus = 'active';
    this.saveCachedLicense(res.signedLicense);
    await this.saveSyncState();

    const status = await this.getStatus();
    this.onStatusChanged?.(status);
    return status;
  }

  async refreshLicense(): Promise<DesktopLicenseStatus> {
    await this.syncPublicKeys();
    try {
      await this.refreshLicenseInternal();
    } catch (err) {
      if (err instanceof LicensingApiError && err.code === 'DEVICE_NOT_FOUND') {
        await this.ensureDeviceRegistered();
        await this.refreshLicenseInternal();
      } else {
        throw err;
      }
    }
    const status = await this.getStatus();
    this.onStatusChanged?.(status);
    return status;
  }

  async deactivateCurrentDevice(): Promise<{ revokedLicenses: number }> {
    const identity = await this.deviceIdentity.getOrCreateIdentity();
    const res = await this.withAutoRefresh(async (token) => {
      const challenge = await this.api.requestChallenge(token, {
        deviceId: identity.deviceId,
        purpose: 'deactivate',
      });
      const signatureBase64 = await this.deviceIdentity.signChallenge({
        challengeId: challenge.challengeId,
        deviceId: identity.deviceId,
        nonce: challenge.nonce,
        purpose: 'deactivate',
      });
      return this.api.deactivateDevice(token, {
        deviceId: identity.deviceId,
        challengeId: challenge.challengeId,
        signatureBase64,
      });
    });

    const revokedId = this.cachedEnvelope?.payload?.licenseId;
    if (revokedId && !this.syncState.revokedLicenseIds.includes(revokedId)) {
      this.syncState.revokedLicenseIds.push(revokedId);
    }
    this.syncState.deviceStatus = 'deactivated';
    this.removeCachedLicenseFile();
    await this.saveSyncState();
    return { revokedLicenses: res.revokedLicenses };
  }

  async logoutLicensingAccount(): Promise<void> {
    await this.platformManager.secureStorage.delete(ACCESS_TOKEN_KEY);
    await this.platformManager.secureStorage.delete(REFRESH_TOKEN_KEY);
    this.syncState.licensingAccount = null;
    this.resetSessionStateForAccount(undefined);
    await this.saveSyncState();
  }

  async getPlans(): Promise<LicensingPlanInfo[]> {
    return this.api.getPlans();
  }

  async createCheckout(input: { planCode: string; billingInterval: 'month' | 'year' }) {
    const identity = await this.deviceIdentity.getOrCreateIdentity();
    return this.withAutoRefresh((token) =>
      this.api.createCheckout(token, {
        planCode: input.planCode,
        billingInterval: input.billingInterval,
        deviceId: identity.deviceId,
      })
    );
  }

  async cancelSubscription(reason?: string) {
    const res = await this.withAutoRefresh((token) => this.api.cancelSubscription(token, reason));
    await this.syncWithServer(false);
    return res;
  }

  async getPaymentMode() {
    return this.api.getPaymentMode();
  }

  async getSubscriptionOverview() {
    return this.withAutoRefresh((token) => this.api.getMySubscription(token));
  }

  async requestPlanApproval(input: {
    planCode: string;
    billingInterval: 'month' | 'year';
    notes?: string;
  }) {
    // Best-effort device registration so Super Admin can issue a device-bound license immediately upon approval
    await this.ensureDeviceRegistered().catch(() => {});
    return this.withAutoRefresh((token) => this.api.requestPlanApproval(token, input));
  }
}

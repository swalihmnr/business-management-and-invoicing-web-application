import { LicenseFeatures, LicensePayload } from './license-verifier';

export type LicenseAccessMode = 'licensed' | 'unlicensed' | 'expired' | 'read_only_expired';

export interface EffectiveEntitlements {
  canCreateInvoices: boolean;
  canAccessExistingData: boolean;
  features: LicenseFeatures;
  mode: LicenseAccessMode;
  reason?: string;
}

const RESTRICTED_FEATURES: LicenseFeatures = {
  maxInvoices: 0,
  advancedReports: false,
  customTemplates: false,
  multipleUsers: false,
  maxDevices: 1,
};

/**
 * Centralized entitlement computation for the desktop application.
 * Business data remains accessible for viewing/backup even when a license expires.
 */
export function evaluateEntitlements(
  verifiedPayload: LicensePayload | null,
  verificationErrorReason?: string
): EffectiveEntitlements {
  if (!verifiedPayload) {
    const expired =
      verificationErrorReason === 'LICENSE_EXPIRED' ||
      verificationErrorReason === 'OFFLINE_LEASE_EXPIRED';

    return {
      canCreateInvoices: false,
      canAccessExistingData: true, // Always preserve read/backup access to local data
      features: RESTRICTED_FEATURES,
      mode: expired ? 'read_only_expired' : 'unlicensed',
      reason: verificationErrorReason,
    };
  }

  return {
    canCreateInvoices: true,
    canAccessExistingData: true,
    features: verifiedPayload.features,
    mode: 'licensed',
  };
}


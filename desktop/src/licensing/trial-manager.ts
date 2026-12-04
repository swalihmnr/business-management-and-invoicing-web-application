import { DeviceIdentityManager } from './device-identity';
import { LicensingApiClient } from './licensing-api';

export class TrialManager {
  constructor(
    private readonly api: LicensingApiClient,
    private readonly deviceIdentity: DeviceIdentityManager
  ) {}

  async activateOnlineTrial(params: {
    accessToken: string;
    platform: NodeJS.Platform;
    architecture: 'x64' | 'arm64' | 'ia32';
    applicationVersion: string;
    deviceLabel?: string;
  }) {
    const identity = await this.deviceIdentity.getOrCreateIdentity();
    const challenge = await this.api.requestChallenge(params.accessToken, {
      deviceId: identity.deviceId,
      purpose: 'trial',
    });

    const signatureBase64 = await this.deviceIdentity.signChallenge({
      challengeId: challenge.challengeId,
      deviceId: identity.deviceId,
      nonce: challenge.nonce,
      purpose: 'trial',
    });

    return this.api.activateTrial(params.accessToken, {
      deviceId: identity.deviceId,
      devicePublicKey: identity.devicePublicKey,
      installationId: identity.installationId,
      platform: params.platform,
      architecture: params.architecture,
      applicationVersion: params.applicationVersion,
      deviceLabel: params.deviceLabel,
      challengeId: challenge.challengeId,
      signatureBase64,
    });
  }

  getStatus(accessToken: string) {
    return this.api.getTrialStatus(accessToken);
  }
}


import { BrowserWindow, ipcMain, IpcMainInvokeEvent, shell } from 'electron';
import { DesktopLicenseManager } from '../licensing/license-manager';

function assertTrustedSender(event: IpcMainInvokeEvent, getMainWindow: () => BrowserWindow | null): void {
  const win = getMainWindow();
  if (!win || event.sender.id !== win.webContents.id) {
    throw new Error('Unauthorized IPC sender');
  }
  const frameUrl = event.senderFrame?.url || '';
  if (
    frameUrl &&
    !frameUrl.startsWith('http://localhost:') &&
    !frameUrl.startsWith('http://127.0.0.1:')
  ) {
    throw new Error('Untrusted IPC origin');
  }
}

function assertNonEmptyString(val: unknown, field: string, maxLen = 256): string {
  if (typeof val !== 'string' || !val.trim() || val.trim().length > maxLen) {
    throw new Error(`Invalid ${field}`);
  }
  return val.trim();
}

function assertOptionalString(val: unknown, field: string, maxLen = 128): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  return assertNonEmptyString(val, field, maxLen);
}

export function registerLicenseIpc(
  licenseManager: DesktopLicenseManager,
  getMainWindow: () => BrowserWindow | null
): void {
  const handle = <T>(
    channel: string,
    fn: (event: IpcMainInvokeEvent, ...args: any[]) => Promise<T>
  ) => {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, ...args) => {
      assertTrustedSender(event, getMainWindow);
      try {
        const data = await fn(event, ...args);
        return { ok: true, data };
      } catch (err: any) {
        return {
          ok: false,
          error: {
            code: typeof err?.code === 'string' ? err.code : 'LICENSING_ERROR',
            message: err instanceof Error ? err.message : 'Licensing operation failed',
          },
        };
      }
    });
  };

  handle('license:getStatus', () => licenseManager.getStatus());

  handle('license:requestRegistrationOtp', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.requestRegistrationOtp({
      name: assertOptionalString(p.name, 'name', 120),
      email: assertNonEmptyString(p.email, 'email', 254),
    });
  });

  handle('license:verifyRegistrationOtp', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.verifyRegistrationOtp({
      email: assertNonEmptyString(p.email, 'email', 254),
      otp: assertNonEmptyString(p.otp, 'otp', 16),
    });
  });

  handle('license:register', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.registerAccount({
      name: assertNonEmptyString(p.name, 'name', 120),
      email: assertNonEmptyString(p.email, 'email', 254),
      password: assertNonEmptyString(p.password, 'password', 128),
      otp: assertOptionalString(p.otp, 'otp', 16),
      verificationToken: assertOptionalString(p.verificationToken, 'verificationToken', 256),
    });
  });

  handle('license:login', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.loginAccount({
      email: assertNonEmptyString(p.email, 'email', 254),
      password: assertNonEmptyString(p.password, 'password', 128),
    });
  });

  handle('license:verifyEmail', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.verifyEmail({
      email: assertNonEmptyString(p.email, 'email', 254),
      token: assertNonEmptyString(p.token, 'token', 256),
    });
  });

  handle('license:forgotPassword', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.requestPasswordResetOtp(assertNonEmptyString(p.email, 'email', 254));
  });

  handle('license:verifyResetOtp', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.verifyPasswordResetOtp({
      email: assertNonEmptyString(p.email, 'email', 254),
      otp: assertNonEmptyString(p.otp, 'otp', 16),
    });
  });

  handle('license:resetPassword', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    return licenseManager.resetPasswordWithOtp({
      email: assertNonEmptyString(p.email, 'email', 254),
      otp: assertOptionalString(p.otp, 'otp', 16),
      resetToken: assertOptionalString(p.resetToken, 'resetToken', 256),
      newPassword: assertNonEmptyString(p.newPassword, 'newPassword', 128),
    });
  });

  handle('license:resendVerification', () => licenseManager.resendVerification());

  handle('license:activateTrial', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    const deviceLabel = assertOptionalString(p.deviceLabel, 'deviceLabel', 100);
    return licenseManager.activateTrial(deviceLabel);
  });

  handle('license:refreshLicense', () => licenseManager.refreshLicense());

  handle('license:syncNow', () => licenseManager.syncWithServer(true));

  handle('license:deactivateDevice', () => licenseManager.deactivateCurrentDevice());

  handle('license:logout', () => licenseManager.logoutLicensingAccount());

  handle('license:getPlans', () => licenseManager.getPlans());

  handle('license:createCheckout', async (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    const planCode = assertNonEmptyString(p.planCode, 'planCode', 40);
    const billingInterval = p.billingInterval === 'year' ? 'year' : 'month';
    const openInBrowser = p.openInBrowser !== false;
    const checkout = await licenseManager.createCheckout({ planCode, billingInterval });

    if (openInBrowser && checkout.checkoutUrl) {
      let parsed: URL;
      try {
        parsed = new URL(checkout.checkoutUrl);
      } catch {
        throw new Error('Invalid checkout URL returned by licensing server');
      }
      if (parsed.protocol !== 'https:') {
        throw new Error('Checkout URL must use HTTPS');
      }
      await shell.openExternal(checkout.checkoutUrl);
    }

    return checkout;
  });

  handle('license:cancelSubscription', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    const reason = assertOptionalString(p.reason, 'reason', 500);
    return licenseManager.cancelSubscription(reason);
  });

  handle('license:getPaymentMode', () => licenseManager.getPaymentMode());

  handle('license:getSubscriptionOverview', () => licenseManager.getSubscriptionOverview());

  handle('license:requestPlanApproval', (_event, payload: unknown) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    const planCode = assertNonEmptyString(p.planCode, 'planCode', 40);
    const billingInterval = p.billingInterval === 'year' ? 'year' : 'month';
    const notes = assertOptionalString(p.notes, 'notes', 500);
    return licenseManager.requestPlanApproval({ planCode, billingInterval, notes });
  });

  licenseManager.setStatusListener((status) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('license:statusChanged', status);
    }
  });
}


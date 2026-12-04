import os from 'os';
import path from 'path';
import {
  SafeStorageBackend,
  SecureStorageAdapter,
  SecureStorageUnavailableError,
} from './secure-storage.types';
import { createWindowsSecureStorage } from './windows/secure-storage';
import { createLinuxSecureStorage } from './linux/secure-storage';
import { createMacosSecureStorage } from './macos/secure-storage';

export interface PlatformPaths {
  dataDir: string;
  vaultDir: string;
  licenseDir: string;
  logsDir: string;
}

export interface PlatformManager {
  platform: NodeJS.Platform;
  architecture: 'x64' | 'arm64' | 'ia32';
  hostname: string;
  paths: PlatformPaths;
  secureStorage: SecureStorageAdapter;
}

export function resolveDesktopPlatformPaths(
  platform: NodeJS.Platform = process.platform,
  customUserDataDir?: string
): PlatformPaths {
  if (customUserDataDir) {
    return {
      dataDir: customUserDataDir,
      vaultDir: path.join(customUserDataDir, 'secure-vault'),
      licenseDir: path.join(customUserDataDir, 'licensing'),
      logsDir: path.join(customUserDataDir, 'logs'),
    };
  }

  const home = os.homedir();
  let dataDir: string;
  let logsDir: string;

  if (platform === 'win32') {
    const appData = process.env['APPDATA'] || path.join(home, 'AppData', 'Roaming');
    const localAppData = process.env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local');
    dataDir = path.join(appData, 'BizInvoice');
    logsDir = path.join(localAppData, 'BizInvoice', 'logs');
  } else if (platform === 'darwin') {
    dataDir = path.join(home, 'Library', 'Application Support', 'BizInvoice');
    logsDir = path.join(home, 'Library', 'Logs', 'BizInvoice');
  } else {
    const xdgConfig = process.env['XDG_CONFIG_HOME'] || path.join(home, '.config');
    dataDir = path.join(xdgConfig, 'BizInvoice');
    logsDir = path.join(dataDir, 'logs');
  }

  return {
    dataDir,
    vaultDir: path.join(dataDir, 'secure-vault'),
    licenseDir: path.join(dataDir, 'licensing'),
    logsDir,
  };
}

export function createSecureStorageForPlatform(
  platform: NodeJS.Platform,
  vaultDir: string,
  getBackend?: () => SafeStorageBackend
): SecureStorageAdapter {
  if (platform === 'win32') {
    return createWindowsSecureStorage(vaultDir, getBackend);
  }
  if (platform === 'darwin') {
    return createMacosSecureStorage(vaultDir, getBackend);
  }
  if (platform === 'linux') {
    return createLinuxSecureStorage(vaultDir, getBackend);
  }
  throw new SecureStorageUnavailableError(
    'UNSUPPORTED_PLATFORM',
    `Unsupported desktop platform for secure storage: ${platform}`
  );
}

export function normalizeArch(arch: string = process.arch): 'x64' | 'arm64' | 'ia32' {
  if (arch === 'arm64') return 'arm64';
  if (arch === 'ia32') return 'ia32';
  return 'x64';
}

export function createPlatformManager(options?: {
  platform?: NodeJS.Platform;
  arch?: string;
  userDataDir?: string;
  getSafeStorageBackend?: () => SafeStorageBackend;
}): PlatformManager {
  const platform = options?.platform ?? process.platform;
  const paths = resolveDesktopPlatformPaths(platform, options?.userDataDir);
  const secureStorage = createSecureStorageForPlatform(
    platform,
    paths.vaultDir,
    options?.getSafeStorageBackend
  );

  return {
    platform,
    architecture: normalizeArch(options?.arch ?? process.arch),
    hostname: os.hostname(),
    paths,
    secureStorage,
  };
}


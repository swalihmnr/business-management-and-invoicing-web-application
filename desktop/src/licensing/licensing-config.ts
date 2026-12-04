import fs from 'fs';
import path from 'path';

export const DEFAULT_LICENSING_API_URL = 'http://127.0.0.1:6060/api';

function readConfigFile(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { licensingApiUrl?: unknown };
    if (typeof raw?.licensingApiUrl === 'string' && raw.licensingApiUrl.trim()) {
      return raw.licensingApiUrl.trim();
    }
  } catch {
    // Ignore invalid JSON config overrides
  }
  return null;
}

/**
 * Resolves the Licensing Server API base URL across runtime, user override, and build-time config.
 * Precedence:
 *   1. Explicit override passed by caller
 *   2. Runtime env BIZINVOICE_LICENSING_API_URL
 *   3. Optional <userData>/licensing-config.json
 *   4. Optional <resourcesPath>/licensing-config.json or dist/licensing-config.json
 *   5. Default local dev URL (http://127.0.0.1:6060/api)
 */
export function resolveLicensingApiUrl(explicitUrl?: string, userDataDir?: string): string {
  const candidates: Array<string | null | undefined> = [
    explicitUrl,
    process.env['BIZINVOICE_LICENSING_API_URL'],
    userDataDir ? readConfigFile(path.join(userDataDir, 'licensing-config.json')) : null,
    process.resourcesPath ? readConfigFile(path.join(process.resourcesPath, 'licensing-config.json')) : null,
    readConfigFile(path.resolve(__dirname, '..', 'licensing-config.json')),
    readConfigFile(path.resolve(__dirname, '..', '..', 'licensing-config.json')),
    DEFAULT_LICENSING_API_URL,
  ];

  const chosen = candidates.find((c) => typeof c === 'string' && c.trim().length > 0) || DEFAULT_LICENSING_API_URL;
  return chosen.replace(/\/+$/, '');
}


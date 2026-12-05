import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { spawn, ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import { createPlatformManager } from './platform/platform-manager';
import { DesktopLicenseManager } from './licensing/license-manager';
import { registerLicenseIpc } from './ipc/license.ipc';
import { resolvePublicKeyRing } from './licensing/public-keys';
import { resolveLicensingApiUrl } from './licensing/licensing-config';
import { EmbeddedPostgresManager } from './database/embedded-postgres';

let mainWindow: BrowserWindow | null = null;
let backendProcess: ChildProcess | null = null;
let staticServer: http.Server | null = null;
let licenseManager: DesktopLicenseManager | null = null;
let embeddedPg: EmbeddedPostgresManager | null = null;
let isShuttingDown = false;

const FRONTEND_PORT = 5173;
const BACKEND_PORT = 5000;

function getResourcesRoot(): string {
  return app.isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, '..', '..');
}

function getOrCreateJwtSecret(userDataDir: string): string {
  const secretPath = path.join(userDataDir, 'jwt.secret');
  if (fs.existsSync(secretPath)) {
    const val = fs.readFileSync(secretPath, 'utf8').trim();
    if (val.length >= 32) return val;
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  const secret = randomBytes(48).toString('hex');
  fs.writeFileSync(secretPath, secret, { encoding: 'utf8', mode: 0o600 });
  return secret;
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
  };
  return map[ext] || 'application/octet-stream';
}

function startStaticFrontendServer(distDir: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safeRel = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let target = path.join(distDir, safeRel === '/' ? 'index.html' : safeRel);

      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        // SPA fallback to index.html
        target = path.join(distDir, 'index.html');
      }

      fs.readFile(target, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': getMimeType(target) });
        res.end(data);
      });
    });

    server.on('error', reject);
    server.listen(FRONTEND_PORT, '127.0.0.1', () => {
      staticServer = server;
      resolve(FRONTEND_PORT);
    });
  });
}

async function resolveDatabaseUrl(userDataDir: string, root: string): Promise<string> {
  if (process.env['DATABASE_URL'] && process.env['BIZINVOICE_USE_EMBEDDED_DB'] !== 'true') {
    return process.env['DATABASE_URL'];
  }

  const pgDataDir = path.join(userDataDir, 'pgdata');
  const migrationsDir = path.join(root, 'backend', 'prisma', 'migrations');
  embeddedPg = new EmbeddedPostgresManager({
    dataDir: pgDataDir,
    migrationsDir,
    resourcesRoot: root,
    isPackaged: app.isPackaged,
  });

  const result = await embeddedPg.start();
  return result.databaseUrl;
}

function startBackendProcess(
  licenseDir: string,
  databaseUrl: string,
  licensingApiUrl: string
): void {
  const root = getResourcesRoot();
  const backendEntry = path.join(root, 'backend', 'dist', 'server.js');

  if (!fs.existsSync(backendEntry)) {
    console.warn('[Desktop] backend/dist/server.js not found — assuming external backend is running.');
    return;
  }

  const userData = app.getPath('userData');
  const jwtSecret = process.env['JWT_SECRET'] || getOrCreateJwtSecret(userData);
  const embeddedKeys = resolvePublicKeyRing();

  backendProcess = spawn(process.execPath, [backendEntry], {
    cwd: path.dirname(path.dirname(backendEntry)),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(BACKEND_PORT),
      DATABASE_URL: databaseUrl,
      JWT_SECRET: jwtSecret,
      CORS_ORIGIN: `http://localhost:${FRONTEND_PORT},http://127.0.0.1:${FRONTEND_PORT}`,
      LICENSING_API_URL: licensingApiUrl,
      BIZINVOICE_LICENSE_ENFORCEMENT: 'true',
      BIZINVOICE_LICENSE_DIR: licenseDir,
      BIZINVOICE_LICENSE_PUBLIC_KEYS_JSON: JSON.stringify(embeddedKeys),
    },
    stdio: 'inherit',
  });
}

function waitForBackendHealth(timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${BACKEND_PORT}/api/v1/health`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          retry();
        }
      });
      req.on('error', retry);
      req.setTimeout(500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        resolve(); // Open UI anyway so error state can be displayed
      } else {
        setTimeout(check, 50);
      }
    };
    check();
  });
}

async function shutdownServices(): Promise<void> {
  licenseManager?.stopBackgroundSync();

  if (backendProcess) {
    const proc = backendProcess;
    backendProcess = null;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 3000);
      proc.once('exit', () => {
        clearTimeout(timeout);
        resolve();
      });
      try {
        proc.kill('SIGTERM');
      } catch {
        clearTimeout(timeout);
        resolve();
      }
    });
  }

  if (embeddedPg) {
    const pgManager = embeddedPg;
    embeddedPg = null;
    await pgManager.stop().catch((err) => {
      console.error('[Desktop] Failed to stop embedded PostgreSQL cleanly:', err);
    });
  }

  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
}

async function createWindow(): Promise<void> {
  const userData = app.getPath('userData');
  const root = getResourcesRoot();
  const licensingApiUrl = resolveLicensingApiUrl(undefined, userData);
  const platformManager = createPlatformManager({ userDataDir: userData });

  licenseManager = new DesktopLicenseManager(platformManager, app.getVersion(), licensingApiUrl);
  await licenseManager.initialize();
  registerLicenseIpc(licenseManager, () => mainWindow);

  let databaseUrl: string;
  try {
    databaseUrl = await resolveDatabaseUrl(userData, root);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Desktop] Local PostgreSQL startup failed:', message);
    dialog.showErrorBox(
      'BizInvoice Database Startup Failed',
      `Could not initialize the local database inside:\n${path.join(userData, 'pgdata')}\n\nDetails: ${message}`
    );
    app.quit();
    return;
  }

  const frontendDist = path.join(root, 'frontend', 'dist');
  const url = `http://localhost:${FRONTEND_PORT}`;
  if (fs.existsSync(path.join(frontendDist, 'index.html'))) {
    await startStaticFrontendServer(frontendDist);
  }

  startBackendProcess(platformManager.paths.licenseDir, databaseUrl, licensingApiUrl);
  await waitForBackendHealth();

  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'build', 'icon.png')
    : path.resolve(__dirname, '..', 'build', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'BizInvoice',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    // Preserve blank popup window for InvoicePrintModal invoice printing/PDF
    if (!targetUrl || targetUrl === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 900,
          height: 700,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }

    if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
      shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  // Block admin routes in the desktop app — admin panel is web-only.
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    try {
      const urlObj = new URL(navUrl);
      if (urlObj.pathname.startsWith('/admin')) {
        event.preventDefault();
      }
    } catch {
      // ignore malformed URLs
    }
  });

  await mainWindow.loadURL(url);
  licenseManager.startBackgroundSync();
  mainWindow.on('focus', () => {
    void licenseManager?.syncIfDue(15_000);
  });
}

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:paths', () => ({
  userData: app.getPath('userData'),
  logs: app.getPath('logs'),
}));

app.whenReady().then(createWindow);

app.on('before-quit', (event) => {
  if (isShuttingDown) return;
  event.preventDefault();
  isShuttingDown = true;
  void shutdownServices().finally(() => {
    app.exit(0);
  });
});

app.on('window-all-closed', () => {
  // Note: closing the desktop window intentionally leaves the independent
  // Remote Backup Agent running in the background while stopping the local UI & DB cleanly.
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

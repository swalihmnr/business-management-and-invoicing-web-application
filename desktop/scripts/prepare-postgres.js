/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const PG_VERSION = '17.12.0-beta.19';

const TARGET_PACKAGES = {
  'linux-x64': `@embedded-postgres/linux-x64`,
  'linux-arm64': `@embedded-postgres/linux-arm64`,
  'win-x64': `@embedded-postgres/windows-x64`,
  'mac-x64': `@embedded-postgres/darwin-x64`,
  'mac-arm64': `@embedded-postgres/darwin-arm64`,
};

const desktopDir = path.resolve(__dirname, '..');
const pgBinRoot = path.join(desktopDir, 'pg-bin');
const cacheDir = path.join(desktopDir, '.pg-cache');

function resolveCurrentTarget() {
  const osKey =
    process.platform === 'win32'
      ? 'win'
      : process.platform === 'darwin'
        ? 'mac'
        : process.platform;
  return `${osKey}-${process.arch}`;
}

function parseTargetsArg() {
  const arg = process.argv.find((a) => a.startsWith('--targets='));
  if (arg) {
    return arg
      .slice('--targets='.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (process.argv.includes('--all')) {
    return ['linux-x64', 'win-x64', 'mac-x64', 'mac-arm64'];
  }
  return [resolveCurrentTarget()];
}

function downloadFile(url, destPath, redirects = 0) {
  if (redirects > 5) {
    return Promise.reject(new Error(`Too many redirects downloading ${url}`));
  }
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          downloadFile(res.headers.location, destPath, redirects + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }
        const tmp = `${destPath}.part`;
        const file = fs.createWriteStream(tmp);
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => {
            fs.renameSync(tmp, destPath);
            resolve();
          });
        });
        file.on('error', (err) => {
          fs.unlink(tmp, () => reject(err));
        });
      })
      .on('error', reject);
  });
}

function getTarballUrl(packageName) {
  const shortName = packageName.split('/')[1];
  return `https://registry.npmjs.org/${packageName}/-/${shortName}-${PG_VERSION}.tgz`;
}

function hydrateSymlinks(targetDir, symlinksJsonPath) {
  if (!fs.existsSync(symlinksJsonPath)) return;
  const entries = JSON.parse(fs.readFileSync(symlinksJsonPath, 'utf8'));
  for (const { source, target } of entries) {
    // Strip leading "native/" prefix since native/ contents are moved directly into targetDir
    const relSrc = source.replace(/^native[/\\]/, '');
    const relDst = target.replace(/^native[/\\]/, '');
    const srcAbs = path.resolve(targetDir, relSrc);
    const dstAbs = path.resolve(targetDir, relDst);
    if (!fs.existsSync(srcAbs)) continue;

    try {
      const existing = fs.lstatSync(dstAbs);
      if (existing) continue;
    } catch {
      // Destination does not exist yet
    }

    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    const relativeSource = path.relative(path.dirname(dstAbs), srcAbs);
    try {
      fs.symlinkSync(relativeSource, dstAbs);
    } catch {
      // Fallback on filesystems without symlink permission
      fs.copyFileSync(srcAbs, dstAbs);
    }
  }
}

function makeBinsExecutable(binDir) {
  if (!fs.existsSync(binDir) || process.platform === 'win32') return;
  for (const entry of fs.readdirSync(binDir)) {
    const full = path.join(binDir, entry);
    const st = fs.statSync(full);
    if (st.isFile()) {
      fs.chmodSync(full, 0o755);
    }
  }
}

const VC_REDIST_URL = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';
const VC_RUNTIME_DLLS = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll'];

async function ensureWindowsVcRuntime(binDir) {
  const missing = VC_RUNTIME_DLLS.filter((dll) => !fs.existsSync(path.join(binDir, dll)));
  if (missing.length === 0) return;

  if (process.platform === 'win32') {
    const sys32 = path.join(process.env['SystemRoot'] || 'C:\\Windows', 'System32');
    for (const dll of missing) {
      const src = path.join(sys32, dll);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(binDir, dll));
      }
    }
    return;
  }

  try {
    execFileSync('cabextract', ['--version'], { stdio: 'ignore' });
  } catch {
    console.warn('[prepare-postgres] cabextract unavailable; skipping VC runtime bundling for win-x64.');
    return;
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const redistExe = path.join(cacheDir, 'vc_redist.x64.exe');
  if (!fs.existsSync(redistExe)) {
    console.log('[prepare-postgres] Downloading Microsoft VC++ x64 runtime DLLs...');
    await downloadFile(VC_REDIST_URL, redistExe);
  }

  const stage = path.join(cacheDir, 'extract-vc');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  try {
    execFileSync('cabextract', ['-F', 'a12', '-d', stage, redistExe], { stdio: 'ignore' });
    const cabPath = path.join(stage, 'a12');
    if (fs.existsSync(cabPath)) {
      execFileSync('cabextract', ['-d', stage, cabPath], { stdio: 'ignore' });
      for (const dll of missing) {
        const extracted = path.join(stage, `${dll}_amd64`);
        if (fs.existsSync(extracted)) {
          fs.copyFileSync(extracted, path.join(binDir, dll));
        }
      }
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

async function prepareTarget(target) {
  const pkg = TARGET_PACKAGES[target];
  if (!pkg) {
    throw new Error(`Unsupported PostgreSQL target "${target}". Valid: ${Object.keys(TARGET_PACKAGES).join(', ')}`);
  }

  const targetDir = path.join(pgBinRoot, target);
  const markerPath = path.join(targetDir, `.ready-${PG_VERSION}`);
  const expectedBin = path.join(
    targetDir,
    'bin',
    target.startsWith('win-') ? 'postgres.exe' : 'postgres'
  );

  if (fs.existsSync(markerPath) && fs.existsSync(expectedBin)) {
    // Re-verify symlinks and permissions cleanly
    hydrateSymlinks(targetDir, path.join(targetDir, 'pg-symlinks.json'));
    makeBinsExecutable(path.join(targetDir, 'bin'));
    if (target === 'win-x64') {
      await ensureWindowsVcRuntime(path.join(targetDir, 'bin'));
    }
    console.log(`[prepare-postgres] ${target} (${PG_VERSION}) already ready.`);
    return;
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const tgzPath = path.join(cacheDir, `${target}-${PG_VERSION}.tgz`);

  if (!fs.existsSync(tgzPath)) {
    const url = getTarballUrl(pkg);
    console.log(`[prepare-postgres] Downloading ${pkg}@${PG_VERSION}...`);
    await downloadFile(url, tgzPath);
  } else {
    console.log(`[prepare-postgres] Using cached tarball for ${target}...`);
  }

  const stageDir = path.join(cacheDir, `extract-${target}`);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  execFileSync('tar', ['-xzf', tgzPath, '-C', stageDir], { stdio: 'inherit' });

  const nativeDir = path.join(stageDir, 'package', 'native');
  if (!fs.existsSync(nativeDir)) {
    throw new Error(`Missing package/native in ${tgzPath}`);
  }

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.renameSync(nativeDir, targetDir);
  fs.rmSync(stageDir, { recursive: true, force: true });

  // Strip unused static libs & pkgconfig to keep installers lean
  const libDir = path.join(targetDir, 'lib');
  if (fs.existsSync(libDir)) {
    fs.rmSync(path.join(libDir, 'pkgconfig'), { recursive: true, force: true });
    for (const file of fs.readdirSync(libDir)) {
      if (file.endsWith('.a')) {
        fs.rmSync(path.join(libDir, file), { force: true });
      }
    }
  }

  hydrateSymlinks(targetDir, path.join(targetDir, 'pg-symlinks.json'));
  makeBinsExecutable(path.join(targetDir, 'bin'));
  if (target === 'win-x64') {
    await ensureWindowsVcRuntime(path.join(targetDir, 'bin'));
  }

  if (!fs.existsSync(expectedBin)) {
    throw new Error(`Expected PostgreSQL binary not found at ${expectedBin}`);
  }

  fs.writeFileSync(markerPath, `${pkg}@${PG_VERSION}\n`, 'utf8');
  console.log(`[prepare-postgres] Ready: ${target} -> ${targetDir}`);
}

async function main() {
  const targets = parseTargetsArg();
  for (const target of targets) {
    await prepareTarget(target);
  }
}

main().catch((err) => {
  console.error('[prepare-postgres] Failed:', err);
  process.exit(1);
});


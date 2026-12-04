/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('fs');
const path = require('path');

const distConfigPath = path.resolve(__dirname, '..', 'dist', 'licensing-config.json');
const envUrl = process.env['BIZINVOICE_LICENSING_API_URL'];

if (envUrl && envUrl.trim()) {
  fs.mkdirSync(path.dirname(distConfigPath), { recursive: true });
  fs.writeFileSync(
    distConfigPath,
    JSON.stringify({ licensingApiUrl: envUrl.trim().replace(/\/+$/, '') }, null, 2),
    'utf8'
  );
  console.log(`[prepare-config] Baked BIZINVOICE_LICENSING_API_URL -> ${distConfigPath}`);
} else if (fs.existsSync(distConfigPath)) {
  fs.rmSync(distConfigPath, { force: true });
}


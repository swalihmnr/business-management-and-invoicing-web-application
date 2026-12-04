/* eslint-disable @typescript-eslint/no-var-requires */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const releaseDir = path.resolve(__dirname, '..', 'release');
const extensions = new Set(['.exe', '.appimage', '.deb', '.dmg', '.zip', '.blockmap', '.yml']);

if (!fs.existsSync(releaseDir)) {
  console.error(`Release directory does not exist: ${releaseDir}`);
  process.exit(1);
}

const files = fs
  .readdirSync(releaseDir)
  .filter((name) => {
    const ext = path.extname(name).toLowerCase();
    return extensions.has(ext) && name !== 'SHA256SUMS.txt';
  })
  .sort();

if (files.length === 0) {
  console.warn('No release artifacts found to checksum.');
  process.exit(0);
}

const lines = files.map((file) => {
  const buf = fs.readFileSync(path.join(releaseDir, file));
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  return `${hash}  ${file}`;
});

const outPath = path.join(releaseDir, 'SHA256SUMS.txt');
fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
console.log(`Wrote SHA-256 checksums for ${files.length} file(s) -> ${outPath}`);


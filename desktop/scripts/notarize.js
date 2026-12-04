/* eslint-disable @typescript-eslint/no-var-requires */
const { execFileSync } = require('child_process');
const path = require('path');

/**
 * electron-builder afterSign hook for Apple Developer ID notarization (macOS).
 * Uses `xcrun notarytool submit --wait` (Xcode Command Line Tools).
 *
 * Required environment variables when signing/notarizing:
 *   APPLE_ID
 *   APPLE_APP_SPECIFIC_PASSWORD
 *   APPLE_TEAM_ID
 *
 * Set REQUIRE_NOTARIZATION=true in release CI to fail if credentials are missing.
 */
exports.default = async function afterSignNotarize(context) {
  const { electronPlatformName, appOutDir } = context;
  if (electronPlatformName !== 'darwin') {
    return;
  }

  const appleId = process.env.APPLE_ID;
  const password = process.env.APPLE_APP_SPECIFIC_PASSWORD;
  const teamId = process.env.APPLE_TEAM_ID;

  if (!appleId || !password || !teamId) {
    if (process.env.REQUIRE_NOTARIZATION === 'true') {
      throw new Error(
        'macOS notarization required (REQUIRE_NOTARIZATION=true) but APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, or APPLE_TEAM_ID is missing.'
      );
    }
    console.log('[afterSign] Skipping macOS notarization (Apple Developer credentials not set).');
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);
  const zipPath = path.join(appOutDir, `${appName}-notarize.zip`);

  console.log(`[afterSign] Archiving ${appPath} for Apple notarization...`);
  execFileSync('ditto', ['-c', '-k', '--keepParent', appPath, zipPath], { stdio: 'inherit' });

  console.log('[afterSign] Submitting to Apple Notary Service (notarytool)...');
  execFileSync(
    'xcrun',
    [
      'notarytool',
      'submit',
      zipPath,
      '--apple-id',
      appleId,
      '--password',
      password,
      '--team-id',
      teamId,
      '--wait',
    ],
    { stdio: 'inherit' }
  );

  console.log(`[afterSign] Stapling notarization ticket to ${appPath}...`);
  execFileSync('xcrun', ['stapler', 'staple', appPath], { stdio: 'inherit' });
};


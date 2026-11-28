// Expo config plugin: sign Android release builds with your own upload key
// instead of the debug keystore, without committing /android.
//
// Credentials are read from environment variables (CI) or Gradle properties
// (~/.gradle/gradle.properties for local builds):
//   FLUX_KEYSTORE_PATH      absolute path to the .jks / .keystore file
//   FLUX_KEYSTORE_PASSWORD  keystore password
//   FLUX_KEY_ALIAS          key alias inside the keystore
//   FLUX_KEY_PASSWORD       key password (often the same as the store password)
//
// If FLUX_KEYSTORE_PATH is unset the release build falls back to the debug key
// (with a loud warning), so `npx expo run:android --variant release` still works
// on a fresh machine. CI refuses to publish a debug-signed release.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// @flux/release-signing';

const RELEASE_SIGNING_CONFIG = `
        release { ${MARKER}
            def fluxProp = { String name -> System.getenv(name) ?: findProperty(name) }
            def keystorePath = fluxProp('FLUX_KEYSTORE_PATH')
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword fluxProp('FLUX_KEYSTORE_PASSWORD')
                keyAlias fluxProp('FLUX_KEY_ALIAS')
                keyPassword fluxProp('FLUX_KEY_PASSWORD') ?: fluxProp('FLUX_KEYSTORE_PASSWORD')
            }
        }`;

function applyReleaseSigning(gradle) {
    if (gradle.includes(MARKER)) return gradle;

    // 1. Add a `release` entry to signingConfigs, right after `signingConfigs {`.
    if (!/signingConfigs\s*\{/.test(gradle)) {
        throw new Error('[withReleaseSigning] signingConfigs block not found in app/build.gradle');
    }
    gradle = gradle.replace(/signingConfigs\s*\{/, (m) => `${m}${RELEASE_SIGNING_CONFIG}`);

    // 2. Point buildTypes.release at it (debug key fallback for local builds).
    const releaseTypeRe = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
    if (!releaseTypeRe.test(gradle)) {
        throw new Error('[withReleaseSigning] buildTypes.release signingConfig not found in app/build.gradle');
    }
    gradle = gradle.replace(
        releaseTypeRe,
        `$1if (signingConfigs.release.storeFile != null) {
                signingConfig signingConfigs.release
            } else {
                logger.warn('[flux] FLUX_KEYSTORE_PATH not set: release build is signed with the DEBUG key.')
                signingConfig signingConfigs.debug
            }`
    );
    return gradle;
}

module.exports = function withReleaseSigning(config) {
    return withAppBuildGradle(config, (cfg) => {
        if (cfg.modResults.language !== 'groovy') {
            throw new Error('[withReleaseSigning] expected a Groovy app/build.gradle');
        }
        cfg.modResults.contents = applyReleaseSigning(cfg.modResults.contents);
        return cfg;
    });
};

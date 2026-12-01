import packageJson from './package.json';

import type { ExpoConfig } from 'expo/config';

// ---- Project identity (updated by `yarn rename`) --------------------------
const APP_NAME = 'Expo Boilerplate';
const APP_SLUG = 'expo-boilerplate';
const BUNDLE_ID_BASE = 'com.chicmic.expoboilerplate';
// ---------------------------------------------------------------------------

type Variant = 'development' | 'staging' | 'production';

const VARIANT: Variant =
  process.env.APP_VARIANT === 'development' ||
  process.env.APP_VARIANT === 'staging'
    ? process.env.APP_VARIANT
    : 'production';

const SUFFIX: Record<Variant, string> = {
  development: '.dev',
  staging: '.staging',
  production: '',
};
const NAME_SUFFIX: Record<Variant, string> = {
  development: ' (Dev)',
  staging: ' (Staging)',
  production: '',
};

const BUNDLE_IDENTIFIER = `${BUNDLE_ID_BASE}${SUFFIX[VARIANT]}`;

const config: ExpoConfig = {
  name: `${APP_NAME}${NAME_SUFFIX[VARIANT]}`,
  slug: APP_SLUG,
  scheme: `${APP_SLUG}${VARIANT === 'production' ? '' : `-${VARIANT}`}`,
  version: packageJson.version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: BUNDLE_IDENTIFIER,
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#ffffff',
    },
    package: BUNDLE_IDENTIFIER,
  },
  extra: {
    APP_VARIANT: VARIANT,
    // Filled in by `eas init`; required for push notifications.
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
  // OTA updates (expo-updates). A JS bundle is only delivered to builds with the
  // same runtimeVersion, i.e. the same app `version` (bump it when native code changes).
  // The update URL needs EAS_PROJECT_ID (run `eas init`); without it OTA stays off.
  runtimeVersion: { policy: 'appVersion' },
  updates: process.env.EAS_PROJECT_ID
    ? {
        url: `https://u.expo.dev/${process.env.EAS_PROJECT_ID}`,
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 0,
      }
    : { enabled: false },
  experiments: { reactCompiler: true },
  plugins: [
    [
      'expo-dev-client',
      {
        launchMode: 'most-recent',
      },
    ],
    'expo-build-properties',
    'expo-asset',
    'expo-font',
    'expo-secure-store',
    'expo-localization',
    'expo-notifications',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        resizeMode: 'contain',
        backgroundColor: '#ffffff',
      },
    ],
    'expo-image',
    'expo-status-bar',
  ],
};

export default config;

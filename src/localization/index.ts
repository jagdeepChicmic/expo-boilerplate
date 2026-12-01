/* eslint-disable import/no-named-as-default-member */
import en from './resources/en.json';
import hi from './resources/hi.json';

import { storage } from '@storage/mmkv';

import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export const SUPPORTED_LANGUAGES = ['en', 'hi'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

const LANGUAGE_KEY = 'app.language';
const FALLBACK_LANGUAGE: Language = 'en';

const isSupported = (lng?: string | null): lng is Language =>
  !!lng && (SUPPORTED_LANGUAGES as readonly string[]).includes(lng);

/** Saved choice first, then the device language, then English. */
export const getInitialLanguage = (): Language => {
  const saved = storage.getString(LANGUAGE_KEY);
  if (isSupported(saved)) return saved;
  const device = getLocales()[0]?.languageCode;
  return isSupported(device) ? device : FALLBACK_LANGUAGE;
};

i18n.use(initReactI18next).init({
  resources: { en, hi },
  lng: getInitialLanguage(),
  fallbackLng: FALLBACK_LANGUAGE,
  interpolation: { escapeValue: false },
  initAsync: false,
});

// Persist only explicit language changes (registered after init).
i18n.on('languageChanged', lng => storage.set(LANGUAGE_KEY, lng));

export default i18n;

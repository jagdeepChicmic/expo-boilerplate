import { createMMKV } from 'react-native-mmkv';

import type { Storage } from 'redux-persist';

/**
 * Fast, synchronous key-value storage for NON-sensitive data
 * (theme, language, cached UI state). Never store tokens here —
 * use `@storage/secureStorage` instead.
 */
export const storage = createMMKV({ id: 'app-storage' });

/** redux-persist adapter backed by MMKV. */
export const reduxPersistStorage: Storage = {
  setItem: (key, value) => {
    storage.set(key, value);
    return Promise.resolve(true);
  },
  getItem: key => Promise.resolve(storage.getString(key) ?? null),
  removeItem: key => {
    storage.remove(key);
    return Promise.resolve();
  },
};

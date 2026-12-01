import * as SecureStore from 'expo-secure-store';

const AUTH_TOKEN_KEY = 'auth_token';

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/** Encrypted storage (Keychain / Keystore) for secrets such as auth tokens. */
export const getAuthToken = async (): Promise<string | null> => {
  try {
    return await SecureStore.getItemAsync(AUTH_TOKEN_KEY, options);
  } catch {
    return null;
  }
};

export const setAuthToken = (token: string) =>
  SecureStore.setItemAsync(AUTH_TOKEN_KEY, token, options);

export const clearAuthToken = async () => {
  try {
    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY, options);
  } catch {
    // nothing to clear
  }
};

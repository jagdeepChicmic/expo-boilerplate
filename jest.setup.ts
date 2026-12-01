process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.test';

// Native / dev-only modules that can't run under Jest.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    getItemAsync: jest.fn(async (k: string) => store.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => {
      store.delete(k);
    }),
  };
});

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en' }],
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn(), hide: jest.fn() },
}));

jest.mock('@react-native-community/netinfo', () => ({
  useNetInfo: () => ({ isConnected: true, isInternetReachable: true }),
}));

jest.mock('react-native-reanimated', () =>
  require('react-native-reanimated/mock'),
);

jest.mock('redux-devtools-expo-dev-plugin', () => ({
  __esModule: true,
  default: () => (createStore: unknown) => createStore,
}));

jest.mock('@dev-plugins/react-navigation', () => ({
  useReactNavigationDevTools: jest.fn(),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => {
    const map = new Map<string, string>();
    return {
      set: (k: string, v: string) => void map.set(k, v),
      getString: (k: string) => map.get(k),
      remove: (k: string) => map.delete(k),
      clearAll: () => map.clear(),
    };
  },
}));

import CommonReducer from '../CommonReducer';
import api from './api';

import { reduxPersistStorage } from '@storage/mmkv';

import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import {
  FLUSH,
  PAUSE,
  PERSIST,
  persistReducer,
  persistStore,
  PURGE,
  REGISTER,
  REHYDRATE,
} from 'redux-persist';

const commonPersistConfig = {
  key: 'common',
  storage: reduxPersistStorage,
  // MMKV is synchronous, so the 5s "storage is hanging" safety timer is
  // unnecessary (and its un-cleared timer keeps Jest from exiting).
  timeout: 0,
  // Only non-sensitive UI preferences are persisted. The auth token lives in
  // expo-secure-store, and user profile data is deliberately NOT stored at
  // rest - fetch it with RTK Query after startup. Add keys here if your app
  // needs more (never secrets).
  whitelist: ['theme'],
};

const reducers = combineReducers({
  common: persistReducer(commonPersistConfig, CommonReducer),
  [api.reducerPath]: api.reducer,
});

const store = configureStore({
  reducer: reducers,
  middleware: getDefaultMiddleware =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
      },
    }).concat(api.middleware),
  devTools: false,
  enhancers: getDefaultEnhancers => {
    const enhancers = getDefaultEnhancers();
    if (!__DEV__) return enhancers;
    // Dev-only: keep the devtools plugin out of production bundles.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const devToolsEnhancer = require('redux-devtools-expo-dev-plugin').default;
    return enhancers.concat(devToolsEnhancer());
  },
});

export const persistor = persistStore(store);
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
export default store;

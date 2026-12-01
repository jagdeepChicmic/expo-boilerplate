import {
  clearAuthToken,
  getAuthToken,
  setAuthToken,
} from '@storage/secureStorage';

import {
  loginUser,
  logoutUser,
  setAuthReady,
  setUserToken,
  User,
} from './slice';

import { createAsyncThunk } from '@reduxjs/toolkit';

/** Load the token from secure storage into memory (call once on app start). */
export const restoreSession = createAsyncThunk(
  'common/restoreSession',
  async (_: void, { dispatch }) => {
    try {
      const token = await getAuthToken();
      if (token) dispatch(setUserToken(token));
    } finally {
      dispatch(setAuthReady(true));
    }
  },
);

/** Save the token securely, then mark the user as logged in. */
export const signIn = createAsyncThunk(
  'common/signIn',
  async (payload: { token: string; user?: User }, { dispatch }) => {
    await setAuthToken(payload.token);
    dispatch(loginUser(payload));
  },
);

/** Wipe the secure token and log the user out. */
export const signOut = createAsyncThunk(
  'common/signOut',
  async (_: void, { dispatch }) => {
    await clearAuthToken();
    dispatch(logoutUser());
  },
);

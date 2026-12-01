import { THEME } from '@theme/constants';

import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export type User = Record<string, unknown>;

export type CommonState = {
  /** In-memory only. Persisted in expo-secure-store, never in redux-persist. */
  userToken?: string;
  userData?: User;
  theme: THEME;
  /** true once the token has been restored from secure storage. */
  isAuthReady: boolean;
};

const initialState: CommonState = {
  userToken: undefined,
  userData: undefined,
  theme: THEME.DEVICE,
  isAuthReady: false,
};

const common = createSlice({
  name: 'common',
  initialState,
  reducers: {
    loginUser(state, action: PayloadAction<{ token: string; user?: User }>) {
      state.userData = action.payload.user;
      state.userToken = action.payload.token;
    },
    setUserToken(state, action: PayloadAction<string>) {
      state.userToken = action.payload;
    },
    logoutUser(state) {
      state.userData = undefined;
      state.userToken = undefined;
    },
    setAuthReady(state, action: PayloadAction<boolean>) {
      state.isAuthReady = action.payload;
    },
    setTheme(state, action: PayloadAction<THEME>) {
      state.theme = action.payload;
    },
  },
});

export const { loginUser, setUserToken, logoutUser, setAuthReady, setTheme } =
  common.actions;

export default common.reducer;

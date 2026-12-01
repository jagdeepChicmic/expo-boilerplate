import reducer, {
  loginUser,
  logoutUser,
  restoreSession,
  signIn,
  signOut,
} from '@redux/CommonReducer';
import { getAuthToken, setAuthToken } from '@storage/secureStorage';

import { configureStore } from '@reduxjs/toolkit';

const makeStore = () => configureStore({ reducer: { common: reducer } });

describe('common reducer', () => {
  it('logs in and out', () => {
    let state = reducer(undefined, { type: 'init' });
    expect(state.userToken).toBeUndefined();

    state = reducer(state, loginUser({ token: 't', user: { id: 1 } }));
    expect(state.userToken).toBe('t');
    expect(state.userData).toEqual({ id: 1 });

    state = reducer(state, logoutUser());
    expect(state.userToken).toBeUndefined();
    expect(state.userData).toBeUndefined();
  });
});

describe('secure session', () => {
  it('signIn stores the token securely and updates state', async () => {
    const store = makeStore();
    await store.dispatch(signIn({ token: 'abc' }));
    expect(store.getState().common.userToken).toBe('abc');
    expect(await getAuthToken()).toBe('abc');
  });

  it('signOut clears the secure token and state', async () => {
    const store = makeStore();
    await store.dispatch(signIn({ token: 'abc' }));
    await store.dispatch(signOut());
    expect(store.getState().common.userToken).toBeUndefined();
    expect(await getAuthToken()).toBeNull();
  });

  it('restoreSession loads the token and marks auth ready', async () => {
    await setAuthToken('persisted');
    const store = makeStore();
    expect(store.getState().common.isAuthReady).toBe(false);
    await store.dispatch(restoreSession());
    expect(store.getState().common.userToken).toBe('persisted');
    expect(store.getState().common.isAuthReady).toBe(true);
  });

  it('restoreSession marks ready even with no token', async () => {
    await signOutAll();
    const store = makeStore();
    await store.dispatch(restoreSession());
    expect(store.getState().common.userToken).toBeUndefined();
    expect(store.getState().common.isAuthReady).toBe(true);
  });
});

async function signOutAll() {
  const store = makeStore();
  await store.dispatch(signOut());
}

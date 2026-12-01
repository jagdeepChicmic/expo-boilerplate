import { signIn } from '@redux/CommonReducer';
import store from '@redux/store';
import api from '@redux/store/api';
import { getAuthToken } from '@storage/secureStorage';
import Toast from 'react-native-toast-message';

const protectedApi = api.injectEndpoints({
  endpoints: builder => ({
    me: builder.query<unknown, void>({ query: () => '/me' }),
  }),
});

const mockFetchStatus = (status: number) => {
  const fetchMock = jest.fn(
    async () =>
      new Response(JSON.stringify({ message: 'nope' }), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

const sentAuthHeader = (fetchMock: jest.Mock) => {
  const request = (fetchMock.mock.calls as unknown[][])[0][0] as Request;
  return request.headers.get('authorization');
};

const call = async () => {
  const sub = store.dispatch(protectedApi.endpoints.me.initiate());
  await sub;
  sub.unsubscribe();
};

describe('api 401 handling', () => {
  afterAll(async () => {
    store.dispatch(protectedApi.util.resetApiState());
    // RTK batches subscriber notifications with requestAnimationFrame; let it
    // flush so nothing fires after the Jest environment is torn down.
    await new Promise(resolve => setTimeout(resolve, 50));
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    store.dispatch(protectedApi.util.resetApiState());
  });

  it('sends the token as a Bearer header', async () => {
    await store.dispatch(signIn({ token: 'abc' }));
    const fetchMock = mockFetchStatus(200);

    await call();

    expect(sentAuthHeader(fetchMock)).toBe('Bearer abc');
  });

  it('logs out, wipes the secure token and toasts on 401 while logged in', async () => {
    await store.dispatch(signIn({ token: 'expired' }));
    expect(await getAuthToken()).toBe('expired');
    mockFetchStatus(401);

    await call();

    expect(store.getState().common.userToken).toBeUndefined();
    expect(await getAuthToken()).toBeNull();
    expect(Toast.show).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        text1: 'Your session has expired. Please log in again.',
      }),
    );
  });

  it('does nothing special on 401 when logged out (e.g. wrong password)', async () => {
    mockFetchStatus(401);

    await call();

    expect(Toast.show).not.toHaveBeenCalled();
  });
});

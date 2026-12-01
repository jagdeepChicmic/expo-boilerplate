import { API_BASE_URL } from '@utils/constants';

import { signOut } from '../CommonReducer';

import i18n from '@localization';
import { showToast } from '@utils/toast';

import type { RootState } from '../store';

import {
  BaseQueryFn,
  createApi,
  FetchArgs,
  fetchBaseQuery,
  FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
const baseQuery = fetchBaseQuery({
  baseUrl: API_BASE_URL,
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootState).common.userToken;
    if (token) headers.set('authorization', `Bearer ${token}`);
    return headers;
  },
});

const baseQueryWithInterceptor: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const result = await baseQuery(args, api, extraOptions);

  if ('error' in result) {
    const status = result?.error?.status;
    const errorData = result?.error?.data as
      { message?: string; error?: string } | undefined;

    const hasSession = !!(api.getState() as RootState).common.userToken;

    if (status === 401 && hasSession) {
      // Token expired/revoked: clear it and send the user back to login.
      await api.dispatch(signOut());
      showToast('error', i18n.t('errors.sessionExpired'));
    } else if (__DEV__) {
      console.warn(
        `API Error: ${status} - ${errorData?.message || errorData?.error}`,
      );
    }
  }

  return result;
};

const api = createApi({
  baseQuery: baseQueryWithInterceptor,
  endpoints: () => ({}),
});

export default api;

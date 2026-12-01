import { useCallback, useEffect, useState } from 'react';

import { Platform } from 'react-native';

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export type PushPermission = 'granted' | 'denied' | 'undetermined';

/**
 * Requests permission and returns the Expo push token.
 * Needs a physical device and an EAS `projectId` (run `eas init`).
 */
export const registerForPushNotifications = async (): Promise<{
  permission: PushPermission;
  token?: string;
}> => {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      // eslint-disable-next-line import/namespace -- exported via `export *`
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status !== 'granted') {
    status = (await Notifications.requestPermissionsAsync()).status;
  }
  if (status !== 'granted') return { permission: status };

  if (!Device.isDevice) return { permission: 'granted' };

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) return { permission: 'granted' };

  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return { permission: 'granted', token: data };
  } catch {
    return { permission: 'granted' };
  }
};

type Options = {
  /** Ask for permission automatically on mount. Default: false. */
  autoRegister?: boolean;
  /** Called with the Expo push token, e.g. to send it to your backend. */
  onToken?: (token: string) => void;
};

const usePushNotifications = ({
  autoRegister = false,
  onToken,
}: Options = {}) => {
  const [token, setToken] = useState<string | undefined>();
  const [permission, setPermission] = useState<PushPermission>('undetermined');
  const [lastNotification, setLastNotification] =
    useState<Notifications.Notification | null>(null);

  const applyResult = useCallback(
    (result: Awaited<ReturnType<typeof registerForPushNotifications>>) => {
      setPermission(result.permission);
      if (result.token) {
        setToken(result.token);
        onToken?.(result.token);
      }
      return result;
    },
    [onToken],
  );

  const register = useCallback(
    () => registerForPushNotifications().then(applyResult),
    [applyResult],
  );

  useEffect(() => {
    if (autoRegister) registerForPushNotifications().then(applyResult);
  }, [autoRegister, applyResult]);

  useEffect(() => {
    const received =
      Notifications.addNotificationReceivedListener(setLastNotification);
    return () => received.remove();
  }, []);

  return { token, permission, lastNotification, register };
};

export default usePushNotifications;

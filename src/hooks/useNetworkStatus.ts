import { useNetInfo } from '@react-native-community/netinfo';

/** `isOffline` is only true once we *know* there's no connection. */
const useNetworkStatus = () => {
  const { isConnected, isInternetReachable } = useNetInfo();
  const isOffline = isConnected === false || isInternetReachable === false;
  return { isOffline, isOnline: !isOffline };
};

export default useNetworkStatus;

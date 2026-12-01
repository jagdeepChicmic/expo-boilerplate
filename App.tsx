import { useEffect } from 'react';

import NetworkBanner from '@components/NetworkBanner';
import { restoreSession } from '@redux/CommonReducer';
import { preloadFonts } from '@utils/constants';
import { preloadImages } from '@utils/images';

import RootNavigator from './src/navigation/RootNavigator';
import store, {
  persistor,
  useAppDispatch,
  useAppSelector,
} from './src/redux/store';
import './src/localization';

import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';

SplashScreen.preventAutoHideAsync();

const AppContent = () => {
  const dispatch = useAppDispatch();
  const isAuthReady = useAppSelector(state => state.common.isAuthReady);

  useEffect(() => {
    // Preload assets and restore the secure token before showing any UI,
    // so a logged-in user never sees a flash of the login screen.
    (async () => {
      await Promise.all([
        preloadImages(),
        preloadFonts(),
        dispatch(restoreSession()),
      ]);
      SplashScreen.hideAsync();
    })();
  }, [dispatch]);

  if (!isAuthReady) return null;

  return (
    <>
      <RootNavigator />
      <NetworkBanner />
      <Toast />
    </>
  );
};

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Provider store={store}>
          <PersistGate persistor={persistor}>
            <AppContent />
          </PersistGate>
        </Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

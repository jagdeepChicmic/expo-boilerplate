import type { ReactElement } from 'react';

import store from '@redux/store';

import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';

import '@localization';

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

export const renderWithProviders = (ui: ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <Provider store={store}>
        <NavigationContainer>{ui}</NavigationContainer>
      </Provider>
    </SafeAreaProvider>,
  );

/** Render a screen inside a real navigator (screens use useRoute/useNavigation). */
export const renderScreen = (Screen: React.ComponentType<any>) => {
  const Stack = createNativeStackNavigator();
  return renderWithProviders(
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Login" component={Screen} />
    </Stack.Navigator>,
  );
};

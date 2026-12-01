import { useAppSelector } from '@redux/store';
import { useNavigationDevTools } from '@utils/devTools';
import ForgotPasswordScreen from '@screens/ForgotPassword';
import LoginScreen from '@screens/Login';
import SignupScreen from '@screens/Signup';

import { ROUTES } from './constants';
import MainTabs from './MainTabs';
import { RootStackParamList } from './types';

import {
  NavigationContainer,
  useNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

const Stack = createNativeStackNavigator<RootStackParamList>();

const RootNavigator = () => {
  const navigationRef = useNavigationContainerRef();
  useNavigationDevTools(navigationRef);

  const userToken = useAppSelector(state => state.common.userToken);
  return (
    <NavigationContainer ref={navigationRef}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {userToken ? (
          <Stack.Group>
            <Stack.Screen name={ROUTES.MAIN_TABS} component={MainTabs} />
          </Stack.Group>
        ) : (
          <Stack.Group>
            <Stack.Screen name={ROUTES.LOGIN} component={LoginScreen} />
            <Stack.Screen name={ROUTES.SIGNUP} component={SignupScreen} />
            <Stack.Screen
              name={ROUTES.FORGOT_PASSWORD}
              component={ForgotPasswordScreen}
            />
          </Stack.Group>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};
export default RootNavigator;

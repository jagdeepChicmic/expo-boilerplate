import type { NavigationContainerRef } from '@react-navigation/native';

/** Dev-only hook: a no-op in production so the plugin isn't bundled. */
export const useNavigationDevTools = (
  ref: NavigationContainerRef<ReactNavigation.RootParamList>,
) => {
  if (!__DEV__) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@dev-plugins/react-navigation').useReactNavigationDevTools(ref);
};

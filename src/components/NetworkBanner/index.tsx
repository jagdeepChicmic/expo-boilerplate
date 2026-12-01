import { Text } from 'react-native';

import useNetworkStatus from '@hooks/useNetworkStatus';
import useStyles from '@hooks/useStyles';
import { FONT } from '@utils/constants';

import styles from './styles';

import { useTranslation } from 'react-i18next';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Slides in at the top of the screen while the device is offline. */
const NetworkBanner = () => {
  const { isOffline } = useNetworkStatus();
  const { dynamicStyles } = useStyles(styles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  if (!isOffline) return null;

  return (
    <Animated.View
      entering={FadeInUp}
      exiting={FadeOutUp}
      accessibilityRole="alert"
      style={[dynamicStyles.container, { paddingTop: insets.top + 6 }]}
    >
      <Text style={[dynamicStyles.text, { fontFamily: FONT.MEDIUM }]}>
        {t('network.offline')}
      </Text>
    </Animated.View>
  );
};

export default NetworkBanner;

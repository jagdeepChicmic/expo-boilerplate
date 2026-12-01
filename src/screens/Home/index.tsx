import { Pressable, Text, View } from 'react-native';

import styles from './styles';

import AppImage from '@components/AppImage';
import ScreenWrapper from '@components/ScreenWrapper';
import useImages from '@hooks/useImages';
import usePushNotifications from '@hooks/usePushNotifications';
import useStyles from '@hooks/useStyles';
import { signOut } from '@redux/CommonReducer';
import { useAppDispatch } from '@redux/store';
import { FONT } from '@utils/constants';
import { ICONS } from '@utils/icons';
import { STRINGS } from '@utils/strings';
import { showToast } from '@utils/toast';

import { useTranslation } from 'react-i18next';

const Home = () => {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { register } = usePushNotifications();
  const { dynamicStyles, Layout, toggleTheme } = useStyles(styles);
  const IMAGES = useImages();

  const logout = () => {
    dispatch(signOut());
  };

  const enableNotifications = async () => {
    const { permission } = await register();
    if (permission === 'granted') {
      showToast('success', t('home.notificationsEnabled'));
    } else {
      showToast('error', t('home.notificationsDenied'));
    }
  };

  return (
    <ScreenWrapper headerProps={{ title: t('home.title'), showBack: false }}>
      <View style={[Layout.flex, Layout.center]}>
        <Text style={[dynamicStyles.button, { fontFamily: FONT.BOLD }]}>
          {STRINGS.HI}
        </Text>
        <AppImage
          source={IMAGES.MONEY}
          style={{ height: 100, width: 100 }}
          contentFit="contain"
        />
        <ICONS.User width={500} height={50} color="red" />
        <Pressable
          onPress={() =>
            i18n.changeLanguage(i18n.language === 'en' ? 'hi' : 'en')
          }
        >
          <Text>{t('home.translate')}</Text>
        </Pressable>
        <Pressable onPress={toggleTheme}>
          <Text>{t('home.changeTheme')}</Text>
        </Pressable>
        <Pressable onPress={enableNotifications}>
          <Text>{t('home.enableNotifications')}</Text>
        </Pressable>
        <Pressable onPress={logout}>
          <Text>{t('home.logout')}</Text>
        </Pressable>
      </View>
    </ScreenWrapper>
  );
};
export default Home;

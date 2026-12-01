import { Text, View } from 'react-native';

import ScreenWrapper from '@components/ScreenWrapper';
import useStyles from '@hooks/useStyles';
import { FONT } from '@utils/constants';

import styles from './styles';

import { useTranslation } from 'react-i18next';

const Profile = () => {
  const { t } = useTranslation();
  const { dynamicStyles, Layout } = useStyles(styles);

  return (
    <ScreenWrapper
      style={dynamicStyles.screen}
      headerProps={{ title: t('profile.title') }}
    >
      <View style={[Layout.flex, Layout.center]}>
        <Text style={[dynamicStyles.text, { fontFamily: FONT.MEDIUM }]}>
          {t('profile.title')}
        </Text>
      </View>
    </ScreenWrapper>
  );
};

export default Profile;

import { useState } from 'react';

import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';

import Button from '@components/Button';
import FormInput from '@components/FormInput';
import ScreenWrapper from '@components/ScreenWrapper';
import useStyles from '@hooks/useStyles';
import { ROUTES } from '@navigation/constants';
import { RootStackParamList } from '@navigation/types';
import { signIn } from '@redux/CommonReducer';
import { useLoginMutation } from '@redux/ApiReducer';
import { useAppDispatch } from '@redux/store';
import { FONT } from '@utils/constants';
import { LoginForm, loginSchema } from '@utils/schemas';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import styles from './styles';

type Props = NativeStackScreenProps<RootStackParamList, ROUTES.LOGIN>;

const LoginScreen = ({ navigation }: Props) => {
  const { dynamicStyles, Layout, Colors } = useStyles(styles);
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [login, { isLoading }] = useLoginMutation();

  const [submitError, setSubmitError] = useState<string | undefined>(undefined);
  const { control, handleSubmit, formState } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    mode: 'onTouched',
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async values => {
    Keyboard.dismiss();
    setSubmitError(undefined);
    if (isLoading) return;

    try {
      const res = await login(values).unwrap();
      await dispatch(signIn({ token: res.token, user: res.user })).unwrap();
    } catch (err) {
      const message =
        (err as { message?: string })?.message || t('auth.login.failed');
      setSubmitError(message);
    }
  });

  return (
    <ScreenWrapper
      style={dynamicStyles.screen}
      headerProps={{ title: t('auth.login.title'), showBack: false }}
    >
      <Pressable
        style={Layout.flex}
        onPress={Keyboard.dismiss}
        accessible={false}
      >
        <KeyboardAvoidingView
          style={Layout.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={dynamicStyles.card}>
            <Text style={[dynamicStyles.title, { fontFamily: FONT.BOLD }]}>
              {t('auth.login.heading')}
            </Text>
            <Text
              style={[dynamicStyles.subtitle, { fontFamily: FONT.REGULAR }]}
            >
              {t('auth.login.subtitle')}
            </Text>

            <View style={dynamicStyles.form}>
              <FormInput
                control={control}
                name="email"
                accessibilityLabel={t('fields.email')}
                label={t('fields.email')}
                onChangeText={() => setSubmitError(undefined)}
                autoCapitalize="none"
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="next"
                placeholder={t('fields.emailPlaceholder')}
              />

              <FormInput
                control={control}
                name="password"
                accessibilityLabel={t('fields.password')}
                label={t('fields.password')}
                onChangeText={() => setSubmitError(undefined)}
                secureTextEntry
                textContentType="password"
                autoComplete="password"
                returnKeyType="done"
                placeholder={t('fields.passwordPlaceholder')}
              />

              {!!submitError && (
                <Text
                  accessibilityRole="alert"
                  style={[dynamicStyles.submitError, { color: Colors.error }]}
                >
                  {submitError}
                </Text>
              )}

              <Button
                title={t('auth.login.button')}
                onPress={onSubmit}
                loading={isLoading}
                disabled={!formState.isValid}
                accessibilityLabel={t('auth.login.button')}
              />

              <View style={dynamicStyles.linksRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('auth.login.forgotPassword')}
                  onPress={() => navigation.navigate(ROUTES.FORGOT_PASSWORD)}
                  disabled={isLoading}
                >
                  <Text
                    style={[dynamicStyles.link, { fontFamily: FONT.MEDIUM }]}
                  >
                    {t('auth.login.forgotPassword')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('auth.login.goToSignup')}
                  onPress={() => navigation.navigate(ROUTES.SIGNUP)}
                  disabled={isLoading}
                >
                  <Text
                    style={[dynamicStyles.link, { fontFamily: FONT.MEDIUM }]}
                  >
                    {t('auth.login.createAccount')}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </ScreenWrapper>
  );
};

export default LoginScreen;

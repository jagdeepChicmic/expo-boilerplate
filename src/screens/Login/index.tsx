import { useMemo, useState } from 'react';

import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';

import Button from '@components/Button';
import Input from '@components/Input';
import ScreenWrapper from '@components/ScreenWrapper';
import useStyles from '@hooks/useStyles';
import { ROUTES } from '@navigation/constants';
import { RootStackParamList } from '@navigation/types';
import { signIn } from '@redux/CommonReducer';
import { useLoginMutation } from '@redux/ApiReducer';
import { useAppDispatch } from '@redux/store';
import { FONT } from '@utils/constants';
import {
  isValidEmail,
  sanitizeEmail,
  sanitizePassword,
  validateEmail,
  validatePassword,
} from '@utils/validation';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';

import styles from './styles';

type Props = NativeStackScreenProps<RootStackParamList, ROUTES.LOGIN>;

const LoginScreen = ({ navigation }: Props) => {
  const { dynamicStyles, Layout, Colors } = useStyles(styles);
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [login, { isLoading }] = useLoginMutation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitError, setSubmitError] = useState<string | undefined>(undefined);
  const [touched, setTouched] = useState<{
    email?: boolean;
    password?: boolean;
  }>({});

  const emailError = useMemo(() => {
    if (!touched.email) return undefined;
    const key = validateEmail(email);
    return key ? t(key) : undefined;
  }, [email, touched.email, t]);

  const passwordError = useMemo(() => {
    if (!touched.password) return undefined;
    const p = sanitizePassword(password);
    const key = !p ? 'validation.passwordRequired' : validatePassword(p);
    return key ? t(key) : undefined;
  }, [password, touched.password, t]);

  const canSubmit = useMemo(() => {
    const e = sanitizeEmail(email);
    const p = sanitizePassword(password);
    return !!e && isValidEmail(e) && !!p && !validatePassword(p);
  }, [email, password]);

  const onSubmit = async () => {
    Keyboard.dismiss();
    setSubmitError(undefined);
    setTouched({ email: true, password: true });
    if (!canSubmit || isLoading) return;

    const e = sanitizeEmail(email);
    const p = sanitizePassword(password);

    try {
      const res = await login({ email: e, password: p }).unwrap();
      await dispatch(signIn({ token: res.token, user: res.user })).unwrap();
    } catch (err) {
      const message =
        (err as { message?: string })?.message || t('auth.login.failed');
      setSubmitError(message);
    }
  };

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
              <Input
                accessibilityLabel={t('fields.email')}
                label={t('fields.email')}
                value={email}
                onChangeText={text => {
                  setEmail(text);
                  setSubmitError(undefined);
                }}
                onBlur={() => setTouched(t => ({ ...t, email: true }))}
                autoCapitalize="none"
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="next"
                error={emailError}
                placeholder={t('fields.emailPlaceholder')}
              />

              <Input
                accessibilityLabel={t('fields.password')}
                label={t('fields.password')}
                value={password}
                onChangeText={text => {
                  setPassword(text);
                  setSubmitError(undefined);
                }}
                onBlur={() => setTouched(t => ({ ...t, password: true }))}
                secureTextEntry
                textContentType="password"
                autoComplete="password"
                returnKeyType="done"
                error={passwordError}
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
                disabled={!canSubmit}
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

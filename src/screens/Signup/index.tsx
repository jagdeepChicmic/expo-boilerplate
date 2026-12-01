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
import { useSignupMutation } from '@redux/ApiReducer';
import { useAppDispatch } from '@redux/store';
import { FONT } from '@utils/constants';
import {
  isValidEmail,
  sanitizeEmail,
  sanitizeName,
  sanitizePassword,
  validateEmail,
  validatePassword,
} from '@utils/validation';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';

import styles from './styles';

type Props = NativeStackScreenProps<RootStackParamList, ROUTES.SIGNUP>;

const SignupScreen = ({ navigation }: Props) => {
  const { dynamicStyles, Layout, Colors } = useStyles(styles);
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [signup, { isLoading }] = useSignupMutation();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitError, setSubmitError] = useState<string | undefined>(undefined);
  const [touched, setTouched] = useState<{
    name?: boolean;
    email?: boolean;
    password?: boolean;
    confirmPassword?: boolean;
  }>({});

  const nameError = useMemo(() => {
    if (!touched.name) return undefined;
    const n = sanitizeName(name);
    return n ? undefined : t('validation.nameRequired');
  }, [name, touched.name, t]);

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

  const confirmPasswordError = useMemo(() => {
    if (!touched.confirmPassword) return undefined;
    const p = sanitizePassword(password);
    const c = sanitizePassword(confirmPassword);
    if (!c) return t('validation.confirmPasswordRequired');
    if (p !== c) return t('validation.passwordMismatch');
    return undefined;
  }, [confirmPassword, password, touched.confirmPassword, t]);

  const canSubmit = useMemo(() => {
    const n = sanitizeName(name);
    const e = sanitizeEmail(email);
    const p = sanitizePassword(password);
    const c = sanitizePassword(confirmPassword);
    return (
      !!n &&
      !!e &&
      isValidEmail(e) &&
      !!p &&
      !validatePassword(p) &&
      !!c &&
      p === c
    );
  }, [confirmPassword, email, name, password]);

  const onSubmit = async () => {
    Keyboard.dismiss();
    setSubmitError(undefined);
    setTouched({
      name: true,
      email: true,
      password: true,
      confirmPassword: true,
    });
    if (!canSubmit || isLoading) return;

    const n = sanitizeName(name);
    const e = sanitizeEmail(email);
    const p = sanitizePassword(password);

    try {
      const res = await signup({ name: n, email: e, password: p }).unwrap();
      if (res?.token) {
        await dispatch(signIn({ token: res.token, user: res.user })).unwrap();
        return;
      }
      navigation.navigate(ROUTES.LOGIN);
    } catch (err) {
      const message =
        (err as { message?: string })?.message || t('auth.signup.failed');
      setSubmitError(message);
    }
  };

  return (
    <ScreenWrapper
      style={dynamicStyles.screen}
      headerProps={{ title: t('auth.signup.title') }}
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
              {t('auth.signup.heading')}
            </Text>
            <Text
              style={[dynamicStyles.subtitle, { fontFamily: FONT.REGULAR }]}
            >
              {t('auth.signup.subtitle')}
            </Text>

            <View style={dynamicStyles.form}>
              <Input
                accessibilityLabel={t('fields.name')}
                label={t('fields.name')}
                value={name}
                onChangeText={text => {
                  setName(text);
                  setSubmitError(undefined);
                }}
                onBlur={() => setTouched(t => ({ ...t, name: true }))}
                autoCapitalize="words"
                textContentType="name"
                returnKeyType="next"
                error={nameError}
                placeholder={t('fields.namePlaceholder')}
              />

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
                textContentType="newPassword"
                autoComplete="password-new"
                returnKeyType="next"
                error={passwordError}
                placeholder={t('fields.newPasswordPlaceholder')}
              />

              <Input
                accessibilityLabel={t('fields.confirmPassword')}
                label={t('fields.confirmPassword')}
                value={confirmPassword}
                onChangeText={text => {
                  setConfirmPassword(text);
                  setSubmitError(undefined);
                }}
                onBlur={() =>
                  setTouched(t => ({ ...t, confirmPassword: true }))
                }
                secureTextEntry
                textContentType="newPassword"
                returnKeyType="done"
                error={confirmPasswordError}
                placeholder={t('fields.confirmPasswordPlaceholder')}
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
                title={t('auth.signup.button')}
                onPress={onSubmit}
                loading={isLoading}
                disabled={!canSubmit}
                accessibilityLabel={t('auth.signup.button')}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('auth.signup.backToLogin')}
                onPress={() => navigation.navigate(ROUTES.LOGIN)}
                disabled={isLoading}
                style={dynamicStyles.bottomLink}
              >
                <Text style={[dynamicStyles.link, { fontFamily: FONT.MEDIUM }]}>
                  {t('auth.signup.haveAccount')}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </ScreenWrapper>
  );
};

export default SignupScreen;

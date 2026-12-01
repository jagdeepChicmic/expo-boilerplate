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
import { useSignupMutation } from '@redux/ApiReducer';
import { useAppDispatch } from '@redux/store';
import { FONT } from '@utils/constants';
import { SignupForm, signupSchema } from '@utils/schemas';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import styles from './styles';

type Props = NativeStackScreenProps<RootStackParamList, ROUTES.SIGNUP>;

const SignupScreen = ({ navigation }: Props) => {
  const { dynamicStyles, Layout, Colors } = useStyles(styles);
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [signup, { isLoading }] = useSignupMutation();

  const [submitError, setSubmitError] = useState<string | undefined>(undefined);
  const { control, handleSubmit, formState } = useForm<SignupForm>({
    resolver: zodResolver(signupSchema),
    mode: 'onTouched',
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async ({ name, email, password }) => {
    Keyboard.dismiss();
    setSubmitError(undefined);
    if (isLoading) return;

    try {
      const res = await signup({ name, email, password }).unwrap();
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
  });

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
              <FormInput
                control={control}
                name="name"
                accessibilityLabel={t('fields.name')}
                label={t('fields.name')}
                onChangeText={() => setSubmitError(undefined)}
                autoCapitalize="words"
                textContentType="name"
                returnKeyType="next"
                placeholder={t('fields.namePlaceholder')}
              />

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
                textContentType="newPassword"
                autoComplete="password-new"
                returnKeyType="next"
                placeholder={t('fields.newPasswordPlaceholder')}
              />

              <FormInput
                control={control}
                name="confirmPassword"
                accessibilityLabel={t('fields.confirmPassword')}
                label={t('fields.confirmPassword')}
                onChangeText={() => setSubmitError(undefined)}
                secureTextEntry
                textContentType="newPassword"
                returnKeyType="done"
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
                disabled={!formState.isValid}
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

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
import { useForgotPasswordMutation } from '@redux/ApiReducer';
import { FONT } from '@utils/constants';
import { ForgotPasswordForm, forgotPasswordSchema } from '@utils/schemas';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import styles from './styles';

type Props = NativeStackScreenProps<RootStackParamList, ROUTES.FORGOT_PASSWORD>;

const ForgotPasswordScreen = ({ navigation }: Props) => {
  const { dynamicStyles, Layout, Colors } = useStyles(styles);
  const { t } = useTranslation();
  const [forgotPassword, { isLoading }] = useForgotPasswordMutation();

  const [submitError, setSubmitError] = useState<string | undefined>(undefined);
  const [success, setSuccess] = useState<string | undefined>(undefined);
  const { control, handleSubmit, formState } = useForm<ForgotPasswordForm>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: 'onTouched',
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async values => {
    Keyboard.dismiss();
    setSubmitError(undefined);
    setSuccess(undefined);
    if (isLoading) return;

    try {
      const res = await forgotPassword(values).unwrap();
      setSuccess(res?.message || t('auth.forgot.success'));
      setTimeout(() => navigation.navigate(ROUTES.LOGIN), 600);
    } catch (err) {
      const message =
        (err as { message?: string })?.message || t('auth.forgot.failed');
      setSubmitError(message);
    }
  });

  return (
    <ScreenWrapper
      style={dynamicStyles.screen}
      headerProps={{ title: t('auth.forgot.title') }}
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
              {t('auth.forgot.heading')}
            </Text>
            <Text
              style={[dynamicStyles.subtitle, { fontFamily: FONT.REGULAR }]}
            >
              {t('auth.forgot.subtitle')}
            </Text>

            <View style={dynamicStyles.form}>
              <FormInput
                control={control}
                name="email"
                accessibilityLabel={t('fields.email')}
                label={t('fields.email')}
                onChangeText={() => {
                  setSubmitError(undefined);
                  setSuccess(undefined);
                }}
                autoCapitalize="none"
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="done"
                placeholder={t('fields.emailPlaceholder')}
              />

              {!!submitError && (
                <Text
                  accessibilityRole="alert"
                  style={[dynamicStyles.message, { color: Colors.error }]}
                >
                  {submitError}
                </Text>
              )}
              {!!success && (
                <Text style={[dynamicStyles.message, { color: Colors.text }]}>
                  {success}
                </Text>
              )}

              <Button
                title={t('auth.forgot.button')}
                onPress={onSubmit}
                loading={isLoading}
                disabled={!formState.isValid}
                accessibilityLabel={t('auth.forgot.button')}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('auth.signup.backToLogin')}
                onPress={() => navigation.navigate(ROUTES.LOGIN)}
                disabled={isLoading}
                style={dynamicStyles.bottomLink}
              >
                <Text style={[dynamicStyles.link, { fontFamily: FONT.MEDIUM }]}>
                  {t('auth.signup.backToLogin')}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </ScreenWrapper>
  );
};

export default ForgotPasswordScreen;

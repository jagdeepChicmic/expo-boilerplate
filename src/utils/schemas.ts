import { z } from 'zod';

/**
 * Form schemas (zod). Messages are i18n KEYS - the UI translates them with
 * `t(error.message)` (see components/FormInput).
 */
const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'validation.emailRequired')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'validation.emailInvalid');

// >= 8 chars, at least one letter and one number
const password = z
  .string()
  .trim()
  .min(1, 'validation.passwordRequired')
  .min(8, 'validation.passwordMin')
  .regex(/[A-Za-z]/, 'validation.passwordWeak')
  .regex(/[0-9]/, 'validation.passwordWeak');

export const forgotPasswordSchema = z.object({ email });
export type ForgotPasswordForm = z.infer<typeof forgotPasswordSchema>;

export const loginSchema = z.object({ email, password });
export type LoginForm = z.infer<typeof loginSchema>;

export const signupSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'validation.nameRequired')
      .transform(v => v.replace(/\s+/g, ' ')),
    email,
    password,
    confirmPassword: z
      .string()
      .trim()
      .min(1, 'validation.confirmPasswordRequired'),
  })
  .refine(v => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'validation.passwordMismatch',
  });
export type SignupForm = z.infer<typeof signupSchema>;

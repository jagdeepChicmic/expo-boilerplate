/**
 * Validators return i18n KEYS (not English text) so the UI can translate
 * them with `t(key)`.
 */
export const sanitizeEmail = (value: string) => value.trim().toLowerCase();

export const sanitizeName = (value: string) =>
  value.trim().replace(/\s+/g, ' ');

export const sanitizePassword = (value: string) => value.trim();

export const isValidEmail = (email: string) => {
  // Practical email regex (not RFC-perfect; avoids common false positives)
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

export const validateEmail = (value: string) => {
  const e = sanitizeEmail(value);
  if (!e) return 'validation.emailRequired';
  if (!isValidEmail(e)) return 'validation.emailInvalid';
  return undefined;
};

export const validatePassword = (password: string) => {
  // Rule: >= 8 chars, at least 1 letter and 1 number
  if (password.length < 8) return 'validation.passwordMin';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'validation.passwordWeak';
  }
  return undefined;
};

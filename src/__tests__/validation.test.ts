import {
  isValidEmail,
  sanitizeEmail,
  sanitizeName,
  validateEmail,
  validatePassword,
} from '@utils/validation';

describe('validation', () => {
  it('sanitizes email and name', () => {
    expect(sanitizeEmail('  Foo@Bar.COM ')).toBe('foo@bar.com');
    expect(sanitizeName('  John    Doe ')).toBe('John Doe');
  });

  it('validates email format', () => {
    expect(isValidEmail('a@b.co')).toBe(true);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('a b@c.com')).toBe(false);
  });

  it('returns i18n keys for email errors', () => {
    expect(validateEmail('')).toBe('validation.emailRequired');
    expect(validateEmail('nope')).toBe('validation.emailInvalid');
    expect(validateEmail('ok@example.com')).toBeUndefined();
  });

  it('returns i18n keys for password errors', () => {
    expect(validatePassword('short1')).toBe('validation.passwordMin');
    expect(validatePassword('onlyletters')).toBe('validation.passwordWeak');
    expect(validatePassword('12345678')).toBe('validation.passwordWeak');
    expect(validatePassword('abcd1234')).toBeUndefined();
  });
});

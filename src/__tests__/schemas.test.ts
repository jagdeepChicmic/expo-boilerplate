import { loginSchema, signupSchema } from '@utils/schemas';

const messages = (r: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) => r.error?.issues.map(i => i.message) ?? [];

describe('schemas', () => {
  it('login trims and lowercases the email', () => {
    const r = loginSchema.safeParse({
      email: ' A@B.co ',
      password: 'abcd1234',
    });
    expect(r.success && r.data.email).toBe('a@b.co');
  });

  it('login returns i18n keys', () => {
    expect(
      messages(loginSchema.safeParse({ email: '', password: '' })),
    ).toEqual(
      expect.arrayContaining([
        'validation.emailRequired',
        'validation.passwordRequired',
      ]),
    );
    expect(
      messages(loginSchema.safeParse({ email: 'x', password: 'abcd1234' })),
    ).toEqual(['validation.emailInvalid']);
  });

  it('signup requires matching, strong passwords', () => {
    const base = {
      name: 'Jo',
      email: 'a@b.co',
      password: 'abcd1234',
      confirmPassword: 'abcd1234',
    };
    expect(signupSchema.safeParse(base).success).toBe(true);
    expect(
      messages(
        signupSchema.safeParse({ ...base, confirmPassword: 'other123' }),
      ),
    ).toEqual(['validation.passwordMismatch']);
    expect(
      messages(
        signupSchema.safeParse({
          ...base,
          password: 'abcdefgh',
          confirmPassword: 'abcdefgh',
        }),
      ),
    ).toContain('validation.passwordWeak');
  });
});

import LoginScreen from '@screens/Login';

import { fireEvent, screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';

describe('LoginScreen', () => {
  it('shows a translated validation error for an invalid email', async () => {
    await renderScreen(LoginScreen);

    const email = screen.getByPlaceholderText('you@example.com');
    await fireEvent.changeText(email, 'not-an-email');
    await fireEvent(email, 'blur');

    expect(screen.getByText('Enter a valid email.')).toBeTruthy();
  });

  it('disables submit until the form is valid', async () => {
    await renderScreen(LoginScreen);

    expect(
      screen.getByRole('button', { name: 'Login' }).props.accessibilityState
        ?.disabled,
    ).toBe(true);

    await fireEvent.changeText(
      screen.getByPlaceholderText('you@example.com'),
      'user@example.com',
    );
    await fireEvent.changeText(
      screen.getByPlaceholderText('Your password'),
      'abcd1234',
    );

    expect(
      screen.getByRole('button', { name: 'Login' }).props.accessibilityState
        ?.disabled,
    ).toBeFalsy();
  });
});

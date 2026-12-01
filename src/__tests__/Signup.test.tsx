import SignupScreen from '@screens/Signup';

import { fireEvent, screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';

describe('SignupScreen', () => {
  it('shows a mismatch error and keeps submit disabled', async () => {
    await renderScreen(SignupScreen);

    await fireEvent.changeText(screen.getByLabelText('Password'), 'abcd1234');
    const confirm = screen.getByLabelText('Confirm password');
    await fireEvent.changeText(confirm, 'different1');
    await fireEvent(confirm, 'blur');

    expect(await screen.findByText('Passwords do not match.')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Sign up' }).props.accessibilityState
        ?.disabled,
    ).toBe(true);
  });
});

import ForgotPasswordScreen from '@screens/ForgotPassword';

import { fireEvent, screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';

describe('ForgotPasswordScreen', () => {
  it('shows a translated error and disables submit for a bad email', async () => {
    await renderScreen(ForgotPasswordScreen);

    const email = screen.getByLabelText('Email');
    await fireEvent.changeText(email, 'nope');
    await fireEvent(email, 'blur');

    expect(await screen.findByText('Enter a valid email.')).toBeTruthy();
    expect(
      screen
        .getAllByRole('button')
        .some(b => b.props.accessibilityState?.disabled === true),
    ).toBe(true);
  });
});

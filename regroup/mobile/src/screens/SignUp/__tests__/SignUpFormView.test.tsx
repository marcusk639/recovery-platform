/**
 * SignUpFormView Tests
 *
 * Regression coverage for 2026-07-05: both the confirm-password field and
 * the Terms of Service checkbox were seeded in form state (mapPropsToValues)
 * and imported (RatsCheckBox) but never actually rendered — signup could
 * submit with no confirm-password entry and no affirmative terms
 * acceptance. This suite confirms both are now rendered and wired to
 * Formik's field/onChange mechanics.
 *
 * Hardened 2026-07-06: the first version of this test rendered
 * <SignUpFormView> directly with a hand-built FormikProps-shaped object —
 * that doesn't work, because the component's <Field> children read from
 * Formik's own React context (useFormikContext), not from props passed to
 * the outer component. Confirmed via a real Jest run once the test
 * environment was fixed: `TypeError: formik.getFieldProps is not a
 * function`. Wrapping in a real <Formik> provider fixes it.
 */

let mockInvitation: any = null;
jest.mock('../../../state/hooks', () => ({
  useAppSelector: (selector: any) =>
    selector({ user: { invitation: mockInvitation, signUpRole: null } }),
}));

jest.mock('../../../util/platform', () => ({ IOS: false }));

import React from 'react';
import { Linking } from 'react-native';
import { render, cleanup, fireEvent } from '@testing-library/react-native';
import { Formik } from 'formik';
import SignUpFormView from '../SignUpFormView';

// Hardened 2026-07-07: without an explicit unmount between tests, a
// component in this tree (react-native's Animated, per the stack trace)
// leaves a timer scheduled past this file's own teardown, surfacing as
// "You are trying to access a property or method of the Jest environment
// after it has been torn down." The suite still passed, but this is exactly
// the kind of leak that starts flaking in CI once enough of it accumulates.
afterEach(() => {
  cleanup();
  mockInvitation = null;
});

const baseValues = {
  email: '',
  password: '',
  confirmPassword: '',
  termsOfService: false,
  firstName: '',
  lastName: '',
};

function renderForm(initialValues: Partial<typeof baseValues> = {}) {
  return render(
    <Formik initialValues={{ ...baseValues, ...initialValues }} onSubmit={jest.fn()}>
      {(formikProps) => (
        <SignUpFormView
          {...(formikProps as any)}
          error={null}
          navigation={{ navigate: jest.fn() } as any}
        />
      )}
    </Formik>,
  );
}

describe('SignUpFormView', () => {
  it('renders a confirm-password field', () => {
    const { getByTestId } = renderForm();
    expect(getByTestId('signup-confirm-password-input')).toBeTruthy();
  });

  it('renders a Terms of Service checkbox', () => {
    const { getByTestId } = renderForm();
    expect(getByTestId('terms-of-service-checkbox')).toBeTruthy();
  });

  it('reflects values.termsOfService in the checkbox value', () => {
    // RatsCheckBox reports its value as accessibilityState.checked on the
    // testID'd control (the JS checkbox since the RN 0.88 upgrade).
    const { getByTestId } = renderForm({ termsOfService: true });
    expect(getByTestId('terms-of-service-checkbox').props.accessibilityState.checked).toBe(true);
  });

  // The web app routes /terms and /privacy-policy (web app-routing.module.ts);
  // /privacy is its 404 page, which an App Store reviewer opens from here.
  it.each([
    ['Terms of Service', 'https://regroup-app.com/terms'],
    ['Privacy Policy', 'https://regroup-app.com/privacy-policy'],
  ])('the %s link opens the routed web page', (label, url) => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { getByText } = renderForm();
    fireEvent.press(getByText(label));
    expect(openURL).toHaveBeenCalledWith(url);
    openURL.mockRestore();
  });

  it('the confirm-password field is a secure text entry, matching the password field', () => {
    const { getByTestId } = renderForm();
    expect(getByTestId('signup-confirm-password-input').props.secureTextEntry).toBe(true);
  });

  // AA-31: SignUpForm signs up with the invited email whatever the field says
  // (handleUserInvitation), and redeemInvitation refuses any other email. So
  // the field is shown locked to it rather than editable and then ignored.
  describe('with an invitation', () => {
    it('locks the email field to the invited email', () => {
      mockInvitation = { type: 'guest', token: 't1', houseId: 'h1', email: 'r@x.com' };
      const { getByTestId, getByText } = renderForm({ email: 'r@x.com' });
      const input = getByTestId('signup-email-input');
      expect(input.props.editable).toBe(false);
      expect(input.props.value).toBe('r@x.com');
      expect(getByText('This invitation is for this email address.')).toBeTruthy();
    });

    it('leaves the email field editable when the invitation carries no email', () => {
      mockInvitation = { type: 'guest', token: 't1', houseId: 'h1' };
      const { getByTestId, queryByText } = renderForm();
      expect(getByTestId('signup-email-input').props.editable).toBe(true);
      expect(queryByText('This invitation is for this email address.')).toBeNull();
    });
  });

  it('leaves the email field editable with no invitation', () => {
    const { getByTestId } = renderForm();
    expect(getByTestId('signup-email-input').props.editable).toBe(true);
  });
});

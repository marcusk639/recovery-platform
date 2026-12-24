/**
 * RegisterScreen submit: the exact payload sent to registerWithEmail, the
 * loading lock while it runs, and how each failure is worded. Success leaves
 * navigation to the auth state listener.
 */
import {
  agreeToBoth,
  alertSpy,
  atStep2,
  button,
  buttonById,
  datePicker,
  deferred,
  mockNavigate,
  mockRegisterWithEmail,
  mockSignInWithApple,
  mockSignInWithGoogle,
  press,
  pressAndHold,
  settle,
  setup,
  stepTitle,
  switchFor,
  teardown,
  toggle,
  touchable,
  type,
  VALID,
} from '../../../__tests__/registerScreenHarness';
import type {ReactTestInstance} from 'react-test-renderer';

beforeEach(setup);
afterEach(teardown);

const createButton = (root: ReactTestInstance) =>
  buttonById(root, 'register-create-account-button');

async function toStep3(root: ReactTestInstance, name = VALID.displayName) {
  await type(root, 'register-displayname-input', name);
  await press(buttonById(root, 'register-continue-button'));
}

async function submit(root: ReactTestInstance) {
  await agreeToBoth(root);
  await press(createButton(root));
}

const DEFAULT_PAYLOAD = {
  email: VALID.email,
  password: VALID.password,
  displayName: 'Sam',
  recoveryDate: undefined,
  privacySettings: {showRecoveryDate: false, allowDirectMessages: true},
  agreeToTerms: true,
  agreeToPrivacyPolicy: true,
};

describe('payload', () => {
  it('sends the defaults with no recovery date', async () => {
    const root = await atStep2();
    await toStep3(root);
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls).toEqual([[DEFAULT_PAYLOAD]]);
    expect(
      Object.prototype.hasOwnProperty.call(
        mockRegisterWithEmail.mock.calls[0][0],
        'recoveryDate',
      ),
    ).toBe(true);
    expect(mockSignInWithGoogle).not.toHaveBeenCalled();
    expect(mockSignInWithApple).not.toHaveBeenCalled();
  });

  it('sends the picked date and flipped privacy switches', async () => {
    const root = await atStep2();
    await press(touchable(root, 'register-datepicker-button'));
    await settle(() =>
      datePicker(root).props.onSelect(new Date(Date.UTC(2021, 10, 3, 12))),
    );
    await toggle(switchFor(root, 'Share recovery date with groups'));
    await toggle(switchFor(root, 'Allow direct messages'));
    await toStep3(root);
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls).toEqual([
      [
        {
          ...DEFAULT_PAYLOAD,
          recoveryDate: '2021-11-03',
          privacySettings: {showRecoveryDate: true, allowDirectMessages: false},
        },
      ],
    ]);
  });

  it('stores the UTC day of the pick, not its local-time day', async () => {
    // A pick whose local calendar day (as a west-of-UTC device renders it)
    // is the day before its UTC day. Only the Date's own local rendering is
    // skewed; no global timezone is changed.
    class WestOfUtcDate extends Date {
      toLocaleDateString(...args: any[]): string {
        return new Date(
          this.getTime() - 24 * 60 * 60 * 1000,
        ).toLocaleDateString(...args);
      }
    }
    const root = await atStep2();
    await press(touchable(root, 'register-datepicker-button'));
    await settle(() =>
      datePicker(root).props.onSelect(
        new WestOfUtcDate(Date.UTC(2021, 10, 3, 2)),
      ),
    );
    await toStep3(root);
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls[0][0].recoveryDate).toBe(
      '2021-11-03',
    );
  });

  it('keeps a lowercase first initial lowercase', async () => {
    const root = await atStep2();
    await toggle(switchFor(root, 'Use first initial only'));
    await toStep3(root, 'sam');
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls[0][0].displayName).toBe('s.');
  });

  it('sends the first initial and a dot when initial-only is on', async () => {
    const root = await atStep2();
    await toggle(switchFor(root, 'Use first initial only'));
    await toStep3(root, 'Jordan');
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls[0][0].displayName).toBe('J.');
  });

  it('sends the name untrimmed, as typed', async () => {
    const root = await atStep2();
    await toStep3(root, '  Sam ');
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls[0][0].displayName).toBe('  Sam ');
  });

  it('takes the initial from a leading space as typed', async () => {
    const root = await atStep2();
    await toggle(switchFor(root, 'Use first initial only'));
    await toStep3(root, ' Sam');
    await submit(root);
    expect(mockRegisterWithEmail.mock.calls[0][0].displayName).toBe(' .');
  });

  it('does not trim the email before validating it', async () => {
    const root = await atStep2();
    await press(button(root, 'Back'));
    await type(root, 'register-email-input', 'test@example.com ');
    await press(buttonById(root, 'register-next-button'));
    // ' ' fails the email regex, so the step does not advance.
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });
});

describe('while registering', () => {
  it('locks Back and Create Account, then unlocks', async () => {
    const pending = deferred();
    mockRegisterWithEmail.mockReturnValue(pending.promise);
    const root = await atStep2();
    await toStep3(root);
    await agreeToBoth(root);
    await pressAndHold(createButton(root));
    expect(createButton(root).props.loading).toBe(true);
    expect(createButton(root).props.disabled).toBe(true);
    expect(button(root, 'Back').props.disabled).toBe(true);

    await settle(() => pending.resolve());
    expect(createButton(root).props.loading).toBe(false);
    expect(createButton(root).props.disabled).toBe(false);
    expect(button(root, 'Back').props.disabled).toBe(false);
  });

  it('leaves navigation to the auth listener on success', async () => {
    const root = await atStep2();
    await toStep3(root);
    await submit(root);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(stepTitle(root)).toEqual(['Terms of Service & Privacy']);
  });
});

describe('failures', () => {
  it.each([
    [
      'auth/email-already-in-use',
      'This email is already registered. Please use a different email or sign in.',
    ],
    ['[auth/invalid-email] bad', 'The email address is not valid.'],
    [
      'weak-password',
      'The password is too weak. Please choose a stronger password.',
    ],
    ['auth/network-request-failed', 'Registration failed. Please try again.'],
    ['', 'Registration failed. Please try again.'],
    // Near misses: only the full code fragment matches.
    ['auth/weak', 'Registration failed. Please try again.'],
    ['auth/invalid', 'Registration failed. Please try again.'],
    ['email-already', 'Registration failed. Please try again.'],
    // The first matching fragment wins.
    ['invalid-email weak-password', 'The email address is not valid.'],
    [
      'weak-password email-already-in-use',
      'This email is already registered. Please use a different email or sign in.',
    ],
  ])('maps the error %p to its message', async (message, shown) => {
    mockRegisterWithEmail.mockRejectedValue(new Error(message));
    const root = await atStep2();
    await toStep3(root);
    await submit(root);
    expect(alertSpy.mock.calls).toEqual([['Registration Error', shown]]);
    expect(stepTitle(root)).toEqual(['Terms of Service & Privacy']);
    expect(createButton(root).props.loading).toBe(false);
    expect(createButton(root).props.disabled).toBe(false);
  });

  it('checks the message, not the error code', async () => {
    mockRegisterWithEmail.mockRejectedValue(
      Object.assign(new Error('nope'), {code: 'auth/email-already-in-use'}),
    );
    const root = await atStep2();
    await toStep3(root);
    await submit(root);
    expect(alertSpy.mock.calls[0][1]).toBe(
      'Registration failed. Please try again.',
    );
  });

  it('uses the generic message for a non-Error rejection', async () => {
    mockRegisterWithEmail.mockRejectedValue('email-already-in-use');
    const root = await atStep2();
    await toStep3(root);
    await submit(root);
    expect(alertSpy.mock.calls).toEqual([
      ['Registration Error', 'Registration failed. Please try again.'],
    ]);
  });

  it('can retry after a failure', async () => {
    mockRegisterWithEmail.mockRejectedValueOnce(new Error('x'));
    const root = await atStep2();
    await toStep3(root);
    await submit(root);
    await press(createButton(root));
    expect(mockRegisterWithEmail).toHaveBeenCalledTimes(2);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });
});

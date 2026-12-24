/**
 * RegisterScreen social sign-in on step 1: which buttons show per platform,
 * which auth call each fires, the loading lock, and the failure alert.
 */
import {Platform} from 'react-native';
import {
  alertSpy,
  buttonById,
  deferred,
  mockNavigate,
  mockRegisterWithEmail,
  mockSignInWithApple,
  mockSignInWithGoogle,
  press,
  pressAndHold,
  render,
  settle,
  setup,
  social,
  stepTitle,
  teardown,
} from '../../../__tests__/registerScreenHarness';
import type {ReactTestInstance} from 'react-test-renderer';

beforeEach(setup);
afterEach(teardown);

const providers = (root: ReactTestInstance) =>
  social(root).map(b => b.props.provider);
const byProvider = (root: ReactTestInstance, provider: string) =>
  social(root).find(b => b.props.provider === provider)!;

describe('buttons per platform', () => {
  it('offers Google and Apple on iOS', async () => {
    Platform.OS = 'ios';
    const root = await render();
    expect(providers(root)).toEqual(['google', 'apple']);
    expect(social(root).map(b => b.props.disabled)).toEqual([false, false]);
  });

  it('offers only Google on Android', async () => {
    Platform.OS = 'android';
    const root = await render();
    expect(providers(root)).toEqual(['google']);
  });
});

describe.each([
  ['google', mockSignInWithGoogle, mockSignInWithApple],
  ['apple', mockSignInWithApple, mockSignInWithGoogle],
])('%s sign-in', (provider, called, other) => {
  it('calls only its provider, with no arguments', async () => {
    const root = await render();
    await press(byProvider(root, provider));
    expect(called.mock.calls).toEqual([[]]);
    expect(other).not.toHaveBeenCalled();
    expect(mockRegisterWithEmail).not.toHaveBeenCalled();
  });

  it('leaves navigation to the auth listener on success', async () => {
    const root = await render();
    await press(byProvider(root, provider));
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });

  it('locks the step while the sign-in is pending', async () => {
    const pending = deferred();
    called.mockReturnValue(pending.promise);
    const root = await render();
    await pressAndHold(byProvider(root, provider));
    expect(social(root).every(b => b.props.disabled === true)).toBe(true);
    const next = buttonById(root, 'register-next-button').props;
    expect(next.disabled).toBe(true);
    expect(next.loading).toBe(true);

    await settle(() => pending.resolve());
    expect(social(root).every(b => b.props.disabled === false)).toBe(true);
    expect(buttonById(root, 'register-next-button').props.loading).toBe(false);
  });

  it('alerts and unlocks when the sign-in fails', async () => {
    called.mockRejectedValue(new Error('auth/cancelled'));
    const root = await render();
    await press(byProvider(root, provider));
    expect(alertSpy.mock.calls).toEqual([
      [
        'Social Sign In Failed',
        'There was a problem signing in. Please try again or use email registration.',
      ],
    ]);
    expect(social(root).every(b => b.props.disabled === false)).toBe(true);
    expect(buttonById(root, 'register-next-button').props.disabled).toBe(false);
  });

  it('alerts the same way for a non-Error rejection', async () => {
    called.mockRejectedValue('nope');
    const root = await render();
    await press(byProvider(root, provider));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Social Sign In Failed');
  });
});

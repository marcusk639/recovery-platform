/**
 * RegisterScreen step 1 (account credentials): the fields, their validation
 * messages, and when Continue advances to the profile step.
 */
import {
  buttonById,
  field,
  fillStep1,
  button,
  mockRegisterWithEmail,
  press,
  render,
  setup,
  stepTitle,
  teardown,
  texts,
  VALID,
} from '../../../__tests__/registerScreenHarness';
import type {ReactTestInstance} from 'react-test-renderer';

beforeEach(setup);
afterEach(teardown);

const errorsOf = (root: ReactTestInstance) => ({
  email: field(root, 'register-email-input').props.error,
  password: field(root, 'register-password-input').props.error,
  confirm: field(root, 'register-confirm-password-input').props.error,
});

const next = (root: ReactTestInstance) =>
  press(buttonById(root, 'register-next-button'));

describe('step 1 fields', () => {
  it('renders the title, description and helper text', async () => {
    const root = await render();
    expect(stepTitle(root)).toEqual(['Create Your Account']);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Start your recovery journey with a secure account.',
        'Password must be at least 8 characters and include a mix of letters and numbers.',
        '- OR -',
      ]),
    );
  });

  it('configures each field', async () => {
    const root = await render();
    const pick = (id: string) => {
      const {
        label,
        placeholder,
        keyboardType,
        autoCapitalize,
        secureTextEntry,
        value,
        error,
      } = field(root, id).props;
      return {
        label,
        placeholder,
        keyboardType,
        autoCapitalize,
        secureTextEntry,
        value,
        error,
      };
    };
    expect(pick('register-email-input')).toEqual({
      label: 'Email',
      placeholder: 'your.email@example.com',
      keyboardType: 'email-address',
      autoCapitalize: 'none',
      secureTextEntry: undefined,
      value: '',
      error: '',
    });
    expect(pick('register-password-input')).toEqual({
      label: 'Password',
      placeholder: 'Create a secure password',
      keyboardType: undefined,
      autoCapitalize: undefined,
      secureTextEntry: true,
      value: '',
      error: '',
    });
    expect(pick('register-confirm-password-input')).toEqual({
      label: 'Confirm Password',
      placeholder: 'Confirm your password',
      keyboardType: undefined,
      autoCapitalize: undefined,
      secureTextEntry: true,
      value: '',
      error: '',
    });
  });

  it('shows typed values in the fields', async () => {
    const root = await render();
    await fillStep1(root, {password: 'abcdefg1', confirm: 'abcdefg2'});
    expect(field(root, 'register-email-input').props.value).toBe(VALID.email);
    expect(field(root, 'register-password-input').props.value).toBe('abcdefg1');
    expect(field(root, 'register-confirm-password-input').props.value).toBe(
      'abcdefg2',
    );
  });

  it('renders an enabled, full-width Continue button', async () => {
    const root = await render();
    const btn = buttonById(root, 'register-next-button').props;
    expect(btn.title).toBe('Continue');
    expect(btn.disabled).toBe(false);
    expect(btn.loading).toBe(false);
    expect(btn.fullWidth).toBe(true);
  });

  it('has no Back button on the first step', async () => {
    const root = await render();
    expect(() => button(root, 'Back')).toThrow('0 "Back" buttons');
  });
});

describe('step 1 validation', () => {
  it('requires an email and a password; empty confirm matches empty', async () => {
    const root = await render();
    await next(root);
    expect(errorsOf(root)).toEqual({
      email: 'Email is required',
      password: 'Password is required',
      confirm: '',
    });
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });

  it.each([
    ['not-an-email', 'Please enter a valid email address'],
    ['a@b', 'Please enter a valid email address'],
    ['a b@c.de', 'Please enter a valid email address'],
  ])('rejects the email %p', async (email, message) => {
    const root = await render();
    await fillStep1(root, {email});
    await next(root);
    expect(errorsOf(root)).toEqual({email: message, password: '', confirm: ''});
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });

  it.each([
    ['abcdef1', 'Password must be at least 8 characters long'],
    ['abcdefgh', 'Password must include at least one letter and one number'],
    ['12345678', 'Password must include at least one letter and one number'],
  ])('rejects the password %p', async (password, message) => {
    const root = await render();
    await fillStep1(root, {password});
    await next(root);
    expect(errorsOf(root)).toEqual({email: '', password: message, confirm: ''});
  });

  it('accepts a password of exactly 8 characters', async () => {
    const root = await render();
    await fillStep1(root, {password: 'abcdefg1'});
    await next(root);
    expect(stepTitle(root)).toEqual(['Your Profile']);
  });

  it('rejects a confirmation that does not match', async () => {
    const root = await render();
    await fillStep1(root, {confirm: 'abcdefg2'});
    await next(root);
    expect(errorsOf(root)).toEqual({
      email: '',
      password: '',
      confirm: 'Passwords do not match',
    });
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });

  it('rejects an empty confirmation of a non-empty password', async () => {
    const root = await render();
    await fillStep1(root, {confirm: ''});
    await next(root);
    expect(errorsOf(root)).toEqual({
      email: '',
      password: '',
      confirm: 'Passwords do not match',
    });
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });

  it('clears each fixed field and keeps the rest on the next attempt', async () => {
    const root = await render();
    await fillStep1(root, {email: 'bad', password: 'short', confirm: 'x'});
    await next(root);
    expect(errorsOf(root)).toEqual({
      email: 'Please enter a valid email address',
      password: 'Password must be at least 8 characters long',
      confirm: 'Passwords do not match',
    });
    await fillStep1(root, {
      email: VALID.email,
      password: 'short',
      confirm: 'x',
    });
    await next(root);
    expect(errorsOf(root)).toEqual({
      email: '',
      password: 'Password must be at least 8 characters long',
      confirm: 'Passwords do not match',
    });
  });

  it('advances with valid credentials, sending nothing yet', async () => {
    const root = await render();
    await fillStep1(root);
    await next(root);
    expect(stepTitle(root)).toEqual(['Your Profile']);
    expect(mockRegisterWithEmail).not.toHaveBeenCalled();
  });

  it('keeps values and clears errors when coming back from step 2', async () => {
    const root = await render();
    await fillStep1(root, {email: 'bad'});
    await next(root);
    await fillStep1(root);
    await next(root);
    await press(button(root, 'Back'));
    expect(stepTitle(root)).toEqual(['Create Your Account']);
    expect(errorsOf(root)).toEqual({email: '', password: '', confirm: ''});
    expect(field(root, 'register-email-input').props.value).toBe(VALID.email);
    expect(field(root, 'register-password-input').props.value).toBe(
      VALID.password,
    );
    expect(field(root, 'register-confirm-password-input').props.value).toBe(
      VALID.password,
    );
  });
});

/**
 * The Login password field is mounted secure (RN 0.88 upgrade, Task 12).
 *
 * AuthModal opens on Sign Up. Both tabs rendered unkeyed fragments, so on
 * switching to Login React reused Sign Up's Email TextInput for the Login
 * password and flipped its secureTextEntry from false to true. Android under
 * the New Architecture does not apply that change to an existing field, so the
 * password showed in clear text (API 36 emulator). Each tab now mounts its own
 * inputs.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {TextInput} from 'react-native';

jest.mock('../../../services/firebase/auth', () => ({
  loginWithEmail: jest.fn(),
  registerWithEmail: jest.fn(),
  signInWithGoogle: jest.fn(),
  signInWithApple: jest.fn(),
}));
jest.mock('../../../store', () => ({
  useAppDispatch: () => jest.fn(() => ({unwrap: () => Promise.resolve()})),
  useAppSelector: () => false,
}));

import AuthModal from '../AuthModal';

it('mounts a new secure password input on the Login tab', async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AuthModal visible onClose={jest.fn()} onAuthSuccess={jest.fn()} />,
    );
  });
  const signupInputs = tree!.root.findAllByType(TextInput);

  await act(async () => {
    let tab = tree!.root.findAll(
      n => typeof n.type === 'string' && n.props.children === 'Login',
    )[0].parent;
    while (tab && typeof tab.props.onPress !== 'function') {
      tab = tab.parent;
    }
    tab!.props.onPress();
  });
  const loginPassword = tree!.root
    .findAllByType(TextInput)
    .find(i => i.props.testID === 'auth-modal-login-password-input')!;

  expect(loginPassword.props.secureTextEntry).toBe(true);
  expect(signupInputs).not.toContain(loginPassword);
});

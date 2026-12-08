/**
 * ForgotPasswordScreen's password-reset call, on the dual-shape auth mock
 * (__mocks__/firebase-modular/auth.js).
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: invalid input sends nothing; a valid address is sent
 * as typed; each auth error code maps to its message.
 */
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);

import React from 'react';
import renderer, {act} from 'react-test-renderer';
import ForgotPasswordScreen from '../ForgotPasswordScreen';

const {instance} = require('../../../../__mocks__/firebase-modular/auth');

type Tree = renderer.ReactTestRenderer;

async function submit(email: string) {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(<ForgotPasswordScreen />);
  });
  await act(async () => {
    tree!.root
      .findByProps({testID: 'forgot-password-email-input'})
      .props.onChangeText(email);
  });
  await act(async () => {
    await tree!.root
      .findByProps({testID: 'forgot-password-reset-button'})
      .props.onPress();
  });
  return tree!;
}

const errorText = (tree: Tree) => {
  const hits = tree.root.findAllByProps({testID: 'forgot-password-error-text'});
  return hits.length ? hits[0].props.children : null;
};

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

it('sends nothing for an invalid address', async () => {
  const reset = jest.spyOn(instance, 'sendPasswordResetEmail');
  const tree = await submit('not-an-email');
  expect(reset).not.toHaveBeenCalled();
  expect(errorText(tree)).toBe('Please enter a valid email address');
});

it('sends the reset email to the address as typed', async () => {
  const reset = jest
    .spyOn(instance, 'sendPasswordResetEmail')
    .mockResolvedValue(undefined);
  const tree = await submit('pat@example.test');
  expect(reset.mock.calls).toEqual([['pat@example.test']]);
  expect(
    tree.root.findAllByProps({testID: 'forgot-password-return-to-login-button'})
      .length,
  ).toBeGreaterThan(0);
});

it.each([
  ['auth/user-not-found', 'No account exists with this email'],
  ['auth/invalid-email', 'Please enter a valid email address'],
  ['auth/too-many-requests', 'Failed to send reset email. Please try again.'],
])('maps %s to its message', async (code, message) => {
  jest
    .spyOn(instance, 'sendPasswordResetEmail')
    .mockRejectedValue(Object.assign(new Error(code), {code}));
  const tree = await submit('pat@example.test');
  expect(errorText(tree)).toBe(message);
});

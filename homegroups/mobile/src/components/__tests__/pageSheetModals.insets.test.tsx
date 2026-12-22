/**
 * Page-sheet modals clear the Android system bars (RN 0.88 upgrade, Task 10).
 *
 * presentationStyle="pageSheet" is iOS-only; on Android these modals are full
 * screen and, under edge-to-edge, drawn under the status and navigation bars.
 * On the API 36 emulator AuthModal's close button sat under the status bar.
 * Each modal's root therefore takes the root insets on Android.
 */
import React from 'react';
import {KeyboardAvoidingView, Platform, StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../../store', () => ({
  useAppDispatch: () => jest.fn(() => ({unwrap: () => Promise.resolve()})),
  useAppSelector: () => false,
}));
jest.mock('../../services/firebase/auth', () => ({
  loginWithEmail: jest.fn(),
  registerWithEmail: jest.fn(),
  signInWithGoogle: jest.fn(),
  signInWithApple: jest.fn(),
}));

// The module object itself, so the spy reaches each modal's import.
const safeArea = require('react-native-safe-area-context');
const INSETS = {top: 40, right: 0, bottom: 48, left: 0};

const originalOS = Platform.OS;
Platform.OS = 'android';
const {default: AuthModal} = require('../onboarding/AuthModal');
const {
  default: ReportContentModal,
} = require('../moderation/ReportContentModal');
const {
  default: EditTransactionModal,
} = require('../treasury/EditTransactionModal');
afterAll(() => {
  Platform.OS = originalOS;
});

beforeEach(() => {
  jest.spyOn(safeArea, 'useSafeAreaInsets').mockReturnValue(INSETS);
});
afterEach(() => jest.restoreAllMocks());

const cases: Array<[string, () => React.ReactElement]> = [
  [
    'AuthModal',
    () => <AuthModal visible onClose={jest.fn()} onAuthSuccess={jest.fn()} />,
  ],
  [
    'ReportContentModal',
    () => (
      <ReportContentModal
        visible
        onClose={jest.fn()}
        contentType="message"
        reportedUserId="u2"
        reportedUserName="Member"
        groupId="g1"
      />
    ),
  ],
  [
    'EditTransactionModal',
    () => (
      <EditTransactionModal
        visible
        groupId="g1"
        onClose={jest.fn()}
        transaction={{
          id: 't1',
          groupId: 'g1',
          type: 'income',
          amount: 10,
          category: 'seventh_tradition',
          description: 'Basket',
          date: new Date('2026-12-01T00:00:00Z'),
          createdBy: 'u1',
          createdAt: new Date('2026-12-01T00:00:00Z'),
        }}
      />
    ),
  ],
];

it.each(cases)(
  '%s pads its root by the Android insets',
  async (_name, make) => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(make());
    });
    const root = StyleSheet.flatten(
      tree!.root.findAllByType(KeyboardAvoidingView)[0].props.style,
    );

    expect(root.paddingTop).toBeGreaterThanOrEqual(INSETS.top);
    expect(root.paddingBottom).toBeGreaterThanOrEqual(INSETS.bottom);
  },
);

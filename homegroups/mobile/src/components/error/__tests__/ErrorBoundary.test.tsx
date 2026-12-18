/**
 * ErrorBoundary's Crashlytics report, on the jest.setup.js crashlytics mock.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: one log line with the message and component stack, then
 * recordError with the thrown error; a Crashlytics failure is swallowed and the
 * fallback still renders.
 */
import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import ErrorBoundary from '../ErrorBoundary';

const mockCrashlytics = require('@react-native-firebase/crashlytics')();

const thrown = new Error('render failed');
const Thrower = () => {
  throw thrown;
};

function renderBoundary() {
  let tree: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );
  });
  return tree!;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
});

it('logs the error with its component stack, then records it', () => {
  const tree = renderBoundary();

  expect(mockCrashlytics.log).toHaveBeenCalledTimes(1);
  const line: string = mockCrashlytics.log.mock.calls[0][0];
  expect(
    line.startsWith(
      'ErrorBoundary caught error: render failed\nComponent stack: ',
    ),
  ).toBe(true);
  expect(mockCrashlytics.recordError.mock.calls).toEqual([[thrown]]);
  expect(mockCrashlytics.log.mock.invocationCallOrder[0]).toBeLessThan(
    mockCrashlytics.recordError.mock.invocationCallOrder[0],
  );
  expect(tree.root.findAllByType(Text).map(t => t.props.children)).toContain(
    'Something went wrong',
  );
});

it('still renders the fallback when Crashlytics throws', () => {
  mockCrashlytics.log.mockImplementationOnce(() => {
    throw new Error('native down');
  });

  const tree = renderBoundary();

  expect(mockCrashlytics.recordError).not.toHaveBeenCalled();
  expect(console.error).toHaveBeenCalledWith(
    'Failed to log error to Crashlytics:',
    expect.any(Error),
  );
  expect(tree.root.findAllByType(Text).map(t => t.props.children)).toContain(
    'Something went wrong',
  );
});

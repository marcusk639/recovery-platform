/**
 * KeyboardAvoidingView props that work under Android edge-to-edge
 * (RN 0.88 upgrade, Task 10).
 *
 * Android used to resize the window for the keyboard (adjustResize), so
 * screens passed behavior={undefined} there. Edge-to-edge stops the resize,
 * so the GroupChat composer sat under the keyboard (API 36 emulator).
 * KeyboardAvoidingView measures its frame relative to its parent, so under a
 * navigator header it also needs the header height as its offset.
 */
import React from 'react';
import {Platform} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {HeaderHeightContext} from '@react-navigation/elements';
import {useKeyboardAvoidance} from '../useKeyboardAvoidance';

const originalOS = Platform.OS;
afterEach(() => {
  Platform.OS = originalOS;
});

const read = (iosOffset: number | undefined, headerHeight?: number) => {
  let result: ReturnType<typeof useKeyboardAvoidance> | undefined;
  const Probe = () => {
    result = useKeyboardAvoidance(iosOffset);
    return null;
  };
  act(() => {
    renderer.create(
      headerHeight === undefined ? (
        <Probe />
      ) : (
        <HeaderHeightContext.Provider value={headerHeight}>
          <Probe />
        </HeaderHeightContext.Provider>
      ),
    );
  });
  return result!;
};

describe('on Android', () => {
  beforeEach(() => {
    Platform.OS = 'android';
  });

  it('pads by the keyboard, offset by the navigator header', () => {
    expect(read(88, 96)).toEqual({
      behavior: 'padding',
      keyboardVerticalOffset: 96,
    });
  });

  it('uses no offset outside a navigator header', () => {
    expect(read(88)).toEqual({behavior: 'padding', keyboardVerticalOffset: 0});
  });
});

describe('on iOS', () => {
  beforeEach(() => {
    Platform.OS = 'ios';
  });

  it("keeps the screen's own offset", () => {
    expect(read(88, 96)).toEqual({
      behavior: 'padding',
      keyboardVerticalOffset: 88,
    });
  });

  it('defaults to no offset', () => {
    expect(read(undefined, 96)).toEqual({
      behavior: 'padding',
      keyboardVerticalOffset: 0,
    });
  });
});

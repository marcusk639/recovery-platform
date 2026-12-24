import {KeyboardAvoidingView, Platform, ScrollView} from 'react-native';
import {render, setUp} from './createGroupHarness';

// The wizard sits under the stack header, and KeyboardAvoidingView measures
// its frame relative to its parent: with no offset, the padding fell short by
// the header height and the footer's Next button stayed under the keyboard.
// The multiline description also left no way to close the keyboard.
setUp();

const originalOS = Platform.OS;
afterEach(() => {
  Platform.OS = originalOS;
});

describe('CreateGroupScreen — keyboard', () => {
  it.each(['ios', 'android'] as const)(
    'offsets the keyboard padding by the header height on %s',
    async os => {
      Platform.OS = os;
      const root = await render(96);
      const avoider = root.findByType(KeyboardAvoidingView);
      expect(avoider.props.behavior).toBe('padding');
      expect(avoider.props.keyboardVerticalOffset).toBe(96);
    },
  );

  it('closes the keyboard when the form is dragged and keeps taps on it', async () => {
    const root = await render(96);
    const [form] = root.findAllByType(ScrollView);
    expect(form.props.keyboardDismissMode).toBe('on-drag');
    expect(form.props.keyboardShouldPersistTaps).toBe('handled');
  });
});

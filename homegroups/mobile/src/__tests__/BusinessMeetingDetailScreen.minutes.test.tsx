import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  MEMBER_GROUP,
  act,
  alertMock,
  fails,
  hangs,
  logs,
  meeting,
  minutesInput,
  mockInsets,
  mockNavigate,
  mockResults,
  pressIcon,
  pressID,
  pressText,
  pressableWithText,
  render,
  resetState,
  setUp,
  texts,
  type,
  updateMinutes,
} from './businessMeetingDetailHarness';

// Characterization tests: pin the minutes section, the minutes editor modal
// and the structured-minutes link before the screen is split.
setUp();

const openMinutes = async () => {
  const root = await render();
  await pressText(root, 'Minutes');
  return root;
};
const openEditor = async () => {
  const root = await openMinutes();
  await pressText(root, 'Add Minutes');
  return root;
};
const modal = (root: ReactTestInstance) => root.findByType(Modal);
const minutesCalls = () => (updateMinutes as jest.Mock).mock.calls;
// The sheet is the host View under the keyboard avoider with the sheet's
// rounded top corners.
const sheetStyle = (root: ReactTestInstance) =>
  root
    .findByType(KeyboardAvoidingView)
    .findAll(n => n.type === 'View')
    .map(n => StyleSheet.flatten(n.props.style))
    .find(style => style?.borderTopLeftRadius === 16)!;

describe('BusinessMeetingDetailScreen — minutes section', () => {
  it('shows the recorded minutes', async () => {
    resetState({meeting: meeting({minutes: 'We met.'})});
    const t = texts(await openMinutes());
    expect(t).toContain('We met.');
    expect(t).not.toContain('No minutes recorded yet');
    expect(t).toContain('Edit Minutes');
  });

  it('offers an admin Add Minutes when none are recorded', async () => {
    const t = texts(await openMinutes());
    expect(t).toContain('No minutes recorded yet');
    expect(t).toContain('Add Minutes');
  });

  it('hides the minutes editor button from a member', async () => {
    resetState({group: MEMBER_GROUP, meeting: meeting({minutes: 'We met.'})});
    const t = texts(await openMinutes());
    expect(t).toContain('We met.');
    expect(t).not.toContain('Edit Minutes');
    expect(t).not.toContain('Add Minutes');
  });

  it('starts with the editor closed', async () => {
    expect(modal(await render()).props).toMatchObject({
      visible: false,
      animationType: 'slide',
      transparent: true,
    });
  });
});

describe('BusinessMeetingDetailScreen — minutes editor', () => {
  it('opens prefilled with the recorded minutes', async () => {
    resetState({meeting: meeting({minutes: 'We met.'})});
    const root = await openMinutes();
    await pressText(root, 'Edit Minutes');
    expect(modal(root).props.visible).toBe(true);
    expect(minutesInput(root).props).toMatchObject({
      value: 'We met.',
      multiline: true,
      textAlignVertical: 'top',
    });
    expect(texts(root)).toContain('Meeting Minutes');
  });

  it('opens empty when no minutes are recorded', async () => {
    const root = await openMinutes();
    await pressText(root, 'Add Minutes');
    expect(minutesInput(root).props.value).toBe('');
  });

  it('saves the typed minutes, closes and confirms', async () => {
    const root = await openMinutes();
    await pressText(root, 'Add Minutes');
    type(minutesInput(root), 'Motion passed.');
    await pressText(root, 'Save Minutes');
    expect(minutesCalls()).toEqual([
      [{meetingId: 'bm1', minutes: 'Motion passed.'}],
    ]);
    expect(modal(root).props.visible).toBe(false);
    expect(alertMock()).toHaveBeenCalledWith(
      'Success',
      'Minutes saved successfully',
    );
  });

  it('stays open and alerts when saving fails, and logs nothing', async () => {
    mockResults['bm/updateMinutes'] = fails(new Error('denied'));
    const root = await openMinutes();
    await pressText(root, 'Add Minutes');
    await pressText(root, 'Save Minutes');
    expect(modal(root).props.visible).toBe(true);
    expect(alertMock()).toHaveBeenCalledWith('Error', 'Failed to save minutes');
    expect(texts(root)).toContain('Save Minutes');
    Object.values(logs).forEach(spy => expect(spy).not.toHaveBeenCalled());
  });

  it('shows a spinner on a disabled save button while saving', async () => {
    mockResults['bm/updateMinutes'] = hangs;
    const root = await openMinutes();
    await pressText(root, 'Add Minutes');
    const save = pressableWithText(root, 'Save Minutes');
    await act(async () => {
      save.props.onPress();
    });
    expect(texts(root)).not.toContain('Save Minutes');
    const spinner = root.findByType(Modal).findByType(ActivityIndicator);
    expect(spinner.props.color).toBe('#FFFFFF');
    let button: ReactTestInstance | null = spinner;
    while (button && button.type !== TouchableOpacity) {
      button = button.parent;
    }
    expect(button!.props.disabled).toBe(true);
  });

  it('closes on the close button without saving', async () => {
    const root = await openMinutes();
    await pressText(root, 'Add Minutes');
    type(minutesInput(root), 'draft');
    await pressIcon(root, 'close');
    expect(modal(root).props.visible).toBe(false);
    expect(minutesCalls()).toEqual([]);
  });

  it('closes on the hardware back button', async () => {
    const root = await openMinutes();
    await pressText(root, 'Add Minutes');
    act(() => modal(root).props.onRequestClose());
    expect(modal(root).props.visible).toBe(false);
  });

  it('discards an unsaved draft when reopened', async () => {
    resetState({meeting: meeting({minutes: 'We met.'})});
    const root = await openMinutes();
    await pressText(root, 'Edit Minutes');
    type(minutesInput(root), 'draft');
    await pressIcon(root, 'close');
    await pressText(root, 'Edit Minutes');
    expect(minutesInput(root).props.value).toBe('We met.');
  });

  it('pads the sheet for the bottom inset on Android', async () => {
    mockInsets.bottom = 24;
    const root = await openEditor();
    expect(sheetStyle(root).paddingBottom).toBe(40);
    expect(root.findByType(KeyboardAvoidingView).props.behavior).toBe(
      'padding',
    );
  });

  it('keeps the base padding without a bottom inset', async () => {
    const style = sheetStyle(await openEditor());
    expect(style.padding).toBe(16);
    expect(style.paddingBottom).toBeUndefined();
  });
});

describe('BusinessMeetingDetailScreen — structured minutes', () => {
  const STRUCTURED = 'business-meeting-view-minutes-bm1';

  it('opens MeetingMinutes with the meeting date in milliseconds', async () => {
    const root = await openMinutes();
    await pressID(root, STRUCTURED);
    expect(mockNavigate).toHaveBeenCalledWith('MeetingMinutes', {
      groupId: 'g1',
      groupName: 'Test Group',
      businessMeetingId: 'bm1',
      meetingDate: new Date(2026, 2, 4, 12, 0).getTime(),
    });
  });

  it('is offered to a member too', async () => {
    resetState({group: MEMBER_GROUP});
    const root = await openMinutes();
    await pressID(root, STRUCTURED);
    expect(mockNavigate).toHaveBeenCalledWith(
      'MeetingMinutes',
      expect.objectContaining({businessMeetingId: 'bm1'}),
    );
  });
});

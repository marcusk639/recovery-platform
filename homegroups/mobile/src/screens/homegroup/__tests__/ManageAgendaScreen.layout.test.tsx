import {StyleSheet} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  dispatched,
  fillAdd,
  item,
  modals,
  openAdd,
  pressIcon,
  pressText,
  render,
  resetState,
  setUp,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: modal presentation, Android bottom insets, and the
// screen's independence from the device time zone.
setUp();

/** The bottom-sheet content View inside a visible Modal. */
const sheet = (modal: ReactTestInstance) =>
  modal.findAll(
    n =>
      n.type === 'View' &&
      StyleSheet.flatten(n.props.style)?.borderTopLeftRadius === 16,
  )[0];

const paddingBottom = (modal: ReactTestInstance) =>
  StyleSheet.flatten(sheet(modal).props.style).paddingBottom;

describe('ManageAgendaScreen — modals', () => {
  it('presents both sheets as transparent slide-up modals', async () => {
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    const shown = modals(root);
    expect(shown).toHaveLength(2);
    shown.forEach(m =>
      expect(m.props).toMatchObject({
        visible: true,
        animationType: 'slide',
        transparent: true,
      }),
    );
  });

  it('wraps the form, not the picker, in a padding KeyboardAvoidingView', async () => {
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    const [form, picker] = modals(root);
    const kav = (m: ReactTestInstance) =>
      m.findAll(n => n.props.behavior === 'padding');
    expect(kav(form).length).toBeGreaterThan(0);
    expect(kav(picker)).toHaveLength(0);
  });

  it('adds no bottom padding without an inset (iOS)', async () => {
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    modals(root).forEach(m => expect(paddingBottom(m)).toBeUndefined());
  });

  it('pads both sheets by the Android bottom inset', async () => {
    resetState({insets: {top: 24, bottom: 34}});
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    modals(root).forEach(m => expect(paddingBottom(m)).toBe(34));
  });

  it('pads by the bottom inset alone, with no top inset', async () => {
    resetState({insets: {top: 0, bottom: 20}});
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    expect(modals(root).map(paddingBottom)).toEqual([20, 20]);
  });

  it('ignores the top inset', async () => {
    resetState({insets: {top: 24, bottom: 0}});
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    expect(modals(root)).toHaveLength(2);
    modals(root).forEach(m => {
      expect(paddingBottom(m)).toBeUndefined();
      expect(
        StyleSheet.flatten(sheet(m).props.style).paddingTop,
      ).toBeUndefined();
    });
  });
});

describe('ManageAgendaScreen — time zone', () => {
  const LOCAL_CALLS = [
    'getHours',
    'getMinutes',
    'getDate',
    'getDay',
    'getMonth',
    'getFullYear',
    'toLocaleDateString',
    'toLocaleTimeString',
    'toLocaleString',
    'getTimezoneOffset',
  ] as const;

  it('reads no local-time Date API while rendering, editing or saving', async () => {
    const spies = LOCAL_CALLS.map(m => jest.spyOn(Date.prototype, m));
    withItems([item({timeAllotted: 30})]);
    const root = await render();
    await pressIcon(root, 'pencil');
    await pressText(root, 'Save Changes');
    await fillAdd(root, {minutes: '45'});
    await pressText(root, 'Add Item');
    spies.forEach(s => expect(s).not.toHaveBeenCalled());
    expect(dispatched().map(a => a.type)).toEqual([
      'agenda/update',
      'agenda/add',
    ]);
  });

  it('keeps allotments as plain minute counts', async () => {
    const root = await render();
    await fillAdd(root, {minutes: '90'});
    await pressText(root, 'Add Item');
    expect(dispatched()[0].arg.item.timeAllotted).toBe(90);
  });
});

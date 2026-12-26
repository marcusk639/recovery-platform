/**
 * EditMeetingInstanceScreen: opening and closing the date and time pickers on
 * iOS and Android. What a pick does to the date is in the .dates spec.
 */
import {
  DEFAULT_NOW,
  localDate,
  openDatePicker,
  openTimePicker,
  pick,
  picker,
  pickers,
  press,
  render,
  saveButton,
  savedUpdates,
  SCHEDULED,
  setOS,
  setUp,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

const savedISO = async (tree: {root: any}) => {
  await press(saveButton(tree.root));
  return (savedUpdates().updates.scheduledAt as Date).toISOString();
};

describe('opening the pickers', () => {
  it('shows no picker at first', async () => {
    const tree = await render();

    expect(pickers(tree.root).length).toBe(0);
  });

  it.each([
    ['ios', 'spinner'],
    ['android', 'default'],
  ] as const)(
    'on %s opens the date picker as %s, no earlier than now',
    async (os, display) => {
      setOS(os);
      const tree = await render();
      await openDatePicker(tree.root);

      expect(pickers(tree.root).length).toBe(1);
      const props = picker(tree.root, 'date')!.props;
      expect(props.display).toBe(display);
      expect((props.value as Date).toISOString()).toBe(SCHEDULED);
      expect((props.minimumDate as Date).toISOString()).toBe(DEFAULT_NOW);
    },
  );

  it.each([
    ['ios', 'spinner'],
    ['android', 'default'],
  ] as const)(
    'on %s opens the time picker as %s, with no minimum',
    async (os, display) => {
      setOS(os);
      const tree = await render();
      await openTimePicker(tree.root);

      expect(pickers(tree.root).length).toBe(1);
      const props = picker(tree.root, 'time')!.props;
      expect(props.display).toBe(display);
      expect((props.value as Date).toISOString()).toBe(SCHEDULED);
      expect(props.minimumDate).toBeUndefined();
    },
  );

  it('can show both pickers at once', async () => {
    const tree = await render();
    await openDatePicker(tree.root);
    await openTimePicker(tree.root);

    expect(pickers(tree.root).map(p => p.props.mode)).toEqual(['date', 'time']);
  });
});

describe('closing the pickers', () => {
  it.each([
    ['ios', 1],
    ['android', 0],
  ] as const)('on %s a picked date leaves %p picker open', async (os, open) => {
    setOS(os);
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', localDate('2027-02-05T08:00'));

    expect(pickers(tree.root).length).toBe(open);
  });

  it.each([
    ['ios', 1],
    ['android', 0],
  ] as const)('on %s a picked time leaves %p picker open', async (os, open) => {
    setOS(os);
    const tree = await render();
    await openTimePicker(tree.root);
    await pick(tree.root, 'time', localDate('2027-01-20T08:00'));

    expect(pickers(tree.root).length).toBe(open);
  });

  it('a dismissed picker changes nothing', async () => {
    setOS('android');
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', undefined);
    await openTimePicker(tree.root);
    await pick(tree.root, 'time', undefined);

    expect(pickers(tree.root).length).toBe(0);
    expect(await savedISO(tree)).toBe(SCHEDULED);
  });
});

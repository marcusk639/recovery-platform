import {
  alertCalls,
  fillMeeting,
  hasText,
  inputProps,
  lastProps,
  next,
  press,
  render,
  setUp,
  texts,
  toStep2,
  typeInto,
} from './createGroupHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;

const PROGRESS = [
  '1',
  'Group Basics',
  '2',
  'Meeting Schedule',
  '3',
  'Location',
  '4',
  'Payment',
];

const meetingName = (root: Root) =>
  inputProps(root, 'Enter meeting name').value;

describe('CreateGroupScreen — several meetings', () => {
  it('adds a meeting that copies meeting 1 and is named after the group', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await typeInto(root, 'Enter meeting name', 'First');
    await press(root, '+');
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Meeting Schedule',
      'Meetings:',
      'Meeting 1',
      'Meeting 2',
      '+',
      'Meeting 2',
      'Remove',
      'Basic Info',
      'Meeting Name',
      'Format',
      'Meeting Location',
      'Online Meeting',
      'No',
      'Location Name',
      'Back',
      'Next',
    ]);
    expect(meetingName(root)).toBe('Serenity');
    expect(inputProps(root, 'Enter location name').value).toBe('Hall');
    expect(lastProps('DayPicker').selectedDay).toBe('monday');
    expect(lastProps('TimePicker').selectedTime).toBe('7:00 PM');
    expect(lastProps('LocationPicker').initialAddress).toBe('1 Elm Street');
    // The copy leaves out the coordinates; meeting 1 keeps them.
    expect(lastProps('LocationPicker').initialLocation).toBeUndefined();
    await press(root, 'Meeting 1');
    expect(lastProps('LocationPicker').initialLocation).toEqual({
      latitude: 39.78,
      longitude: -89.65,
    });
  });

  it('switches between meetings with the tabs', async () => {
    const root = await render();
    await toStep2(root);
    await typeInto(root, 'Enter meeting name', 'First');
    await press(root, '+');
    await typeInto(root, 'Enter meeting name', 'Second');
    await press(root, 'Meeting 1');
    expect(meetingName(root)).toBe('First');
    expect(hasText(root, 'Remove')).toBe(true);
    await press(root, 'Meeting 2');
    expect(meetingName(root)).toBe('Second');
  });

  it('removes the meeting being edited and shows the last one left', async () => {
    const root = await render();
    await toStep2(root);
    await typeInto(root, 'Enter meeting name', 'First');
    await press(root, '+');
    await typeInto(root, 'Enter meeting name', 'Second');
    await press(root, '+');
    await typeInto(root, 'Enter meeting name', 'Third');
    await press(root, 'Remove');
    expect(texts(root).filter(t => /^Meeting \d$/.test(t))).toEqual([
      'Meeting 1',
      'Meeting 2',
      'Meeting 2',
    ]);
    expect(meetingName(root)).toBe('Second');
  });

  it('removes a middle meeting and keeps the same tab index', async () => {
    const root = await render();
    await toStep2(root);
    await typeInto(root, 'Enter meeting name', 'First');
    await press(root, '+');
    await typeInto(root, 'Enter meeting name', 'Second');
    await press(root, '+');
    await typeInto(root, 'Enter meeting name', 'Third');
    await press(root, 'Meeting 2');
    await press(root, 'Remove');
    expect(meetingName(root)).toBe('Third');
    await press(root, 'Remove');
    expect(meetingName(root)).toBe('First');
    expect(hasText(root, 'Remove')).toBe(false);
  });

  // Bug kept: Next validates only the meeting on screen.
  it('lets an incomplete meeting through when another one is shown', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await press(root, '+');
    await typeInto(root, 'Enter location name', '');
    await press(root, 'Meeting 1');
    await next(root);
    expect(alertCalls()).toEqual([]);
    expect(hasText(root, 'Group Location')).toBe(true);
  });
});

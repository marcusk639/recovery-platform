import {
  alertCalls,
  back,
  byTestID,
  callProp,
  fillMeeting,
  hasText,
  inputProps,
  lastProps,
  mockRoute,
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

const fieldErrors = (root: Root) =>
  byTestID(root, 'input-error').map(n => n.props.children);

const meetingName = (root: Root) =>
  inputProps(root, 'Enter meeting name').value;

describe('CreateGroupScreen — step 2, the default meeting', () => {
  it('starts with one blank in-person meeting named after the group', async () => {
    const root = await render();
    await toStep2(root);
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Meeting Schedule',
      'Meetings:',
      'Meeting 1',
      '+',
      'Meeting 1',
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
    expect(inputProps(root, 'Enter meeting format').value).toBe(
      'Open Discussion',
    );
    expect(inputProps(root, 'Enter location name').value).toBe('');
    expect(lastProps('DayPicker').selectedDay).toBe('');
    expect(lastProps('TimePicker').selectedTime).toBe('');
    expect(lastProps('LocationPicker').label).toBe('Address');
    expect(lastProps('LocationPicker').initialAddress).toBe('');
    expect(lastProps('LocationPicker').initialLocation).toBeUndefined();
  });

  it('keeps the meeting when going back to step 1 and forward again', async () => {
    const root = await render();
    await toStep2(root);
    await typeInto(root, 'Enter meeting name', 'Monday Night');
    await back(root);
    expect(hasText(root, 'Group Information')).toBe(true);
    await typeInto(root, 'Enter group name', 'Renamed Group');
    await next(root);
    expect(texts(root).filter(t => t === 'Meeting 1')).toHaveLength(2);
    // The meeting keeps its own name; renaming the group does not touch it.
    expect(meetingName(root)).toBe('Monday Night');
  });

  it('feeds edits back into the fields and pickers', async () => {
    const root = await render();
    await toStep2(root);
    await callProp('DayPicker', 'onSelectDay', 'friday');
    await callProp('TimePicker', 'onSelectTime', '8:00 AM');
    await typeInto(root, 'Enter meeting format', 'Big Book');
    await typeInto(root, 'Enter location name', 'Church Hall');
    expect(lastProps('DayPicker').selectedDay).toBe('friday');
    expect(lastProps('TimePicker').selectedTime).toBe('8:00 AM');
    expect(inputProps(root, 'Enter meeting format').value).toBe('Big Book');
    expect(inputProps(root, 'Enter location name').value).toBe('Church Hall');
  });

  it('starts from a route meeting', async () => {
    mockRoute.params = {
      meeting: {
        id: 'm1',
        name: 'Noon Hope',
        type: 'NA',
        day: 'tuesday',
        time: '12:00 PM',
        online: false,
        location: 'Library',
        address: '5 Oak Road',
        lat: 1,
        lng: 2,
      },
    };
    const root = await render();
    await next(root);
    expect(meetingName(root)).toBe('Noon Hope');
    expect(inputProps(root, 'Enter meeting format').value).toBe(
      'Open Discussion',
    );
    expect(inputProps(root, 'Enter location name').value).toBe('Library');
    expect(lastProps('DayPicker').selectedDay).toBe('tuesday');
    expect(lastProps('TimePicker').selectedTime).toBe('12:00 PM');
    expect(lastProps('LocationPicker').initialAddress).toBe('5 Oak Road');
    // The route meeting's coordinates are not copied.
    expect(lastProps('LocationPicker').initialLocation).toBeUndefined();
  });
});

describe('CreateGroupScreen — step 2 validation', () => {
  it('lists every missing in-person field in one alert', async () => {
    const root = await render();
    await toStep2(root);
    await next(root);
    expect(alertCalls()).toEqual([
      [
        'Please Fix These Errors',
        'Meeting day is required\nMeeting time is required\nLocation name is required\nAddress is required',
      ],
    ]);
    // Only the location name shows inline; day, time and address do not.
    expect(fieldErrors(root)).toEqual(['Location name is required']);
    expect(hasText(root, 'Meetings:')).toBe(true);
  });

  it('treats a blank location name as missing', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await typeInto(root, 'Enter location name', '  ');
    await next(root);
    expect(alertCalls()).toEqual([
      ['Please Fix These Errors', 'Location name is required'],
    ]);
  });

  it('moves on to step 3 once the meeting is complete', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    expect(alertCalls()).toEqual([]);
    expect(hasText(root, 'Group Location')).toBe(true);
  });

  it('asks an online meeting for a link instead of a place', async () => {
    const root = await render();
    await toStep2(root);
    await press(root, 'No');
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Meeting Schedule',
      'Meetings:',
      'Meeting 1',
      '+',
      'Meeting 1',
      'Basic Info',
      'Meeting Name',
      'Format',
      'Meeting Location',
      'Online Meeting',
      'Yes',
      'Online Meeting Link',
      'Back',
      'Next',
    ]);
    expect(() => lastProps('LocationPicker')).not.toThrow();
    expect(inputProps(root, 'Enter location name')).toBeUndefined();
    await callProp('DayPicker', 'onSelectDay', 'monday');
    await callProp('TimePicker', 'onSelectTime', '7:00 PM');
    await typeInto(root, 'Enter online meeting link', '   ');
    await next(root);
    expect(alertCalls()).toEqual([
      [
        'Please Fix These Errors',
        'Meeting link is required for online meetings',
      ],
    ]);
    expect(fieldErrors(root)).toEqual([
      'Meeting link is required for online meetings',
    ]);
    await typeInto(root, 'Enter online meeting link', 'https://zoom.test/1');
    await next(root);
    expect(hasText(root, 'Group Location')).toBe(true);
  });

  it('toggles back to in person', async () => {
    const root = await render();
    await toStep2(root);
    await press(root, 'No');
    await press(root, 'Yes');
    expect(hasText(root, 'No')).toBe(true);
    expect(inputProps(root, 'Enter online meeting link')).toBeUndefined();
    expect(inputProps(root, 'Enter location name')).toBeDefined();
  });

  // Bug kept: the error state is shared by all meetings and is only reset by
  // the next validation, so a stale error follows the user.
  it('keeps a stale location error after switching to online and back', async () => {
    const root = await render();
    await toStep2(root);
    await next(root);
    await press(root, 'No');
    await press(root, 'Yes');
    expect(fieldErrors(root)).toEqual(['Location name is required']);
  });
});

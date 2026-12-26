/**
 * EditMeetingInstanceScreen: showing and editing the scheduled date and time
 * in the device's local zone. Zones are pinned through the harness shims, so
 * these hold under any host TZ: local vs UTC, midnight, and DST days.
 */
import {
  dateTimeLabels,
  DEFAULT_NOW,
  localDate,
  makeInstance,
  openDatePicker,
  openTimePicker,
  pick,
  picker,
  press,
  render,
  saveButton,
  savedUpdates,
  setInstance,
  setUp,
  useZone,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

const savedISO = async (tree: {root: any}) => {
  await press(saveButton(tree.root));
  return (savedUpdates().updates.scheduledAt as Date).toISOString();
};

describe('the date and time labels', () => {
  it.each([
    ['America/Chicago', 'Jan 20, 2027', '1:00 PM'],
    ['Asia/Tokyo', 'Jan 21, 2027', '4:00 AM'],
    ['UTC', 'Jan 20, 2027', '7:00 PM'],
  ])('show %s local time', async (zone, date, time) => {
    useZone(zone);
    const tree = await render();

    expect(dateTimeLabels(tree.root)).toEqual([date, time]);
  });

  it('show local midnight on the local day', async () => {
    useZone('Asia/Tokyo');
    setInstance(makeInstance({scheduledAt: localDate('2027-01-01T00:00')}));
    const tree = await render();

    expect(dateTimeLabels(tree.root)).toEqual(['Jan 1, 2027', '12:00 AM']);
  });

  it('show noon as 12:00 PM', async () => {
    setInstance(makeInstance({scheduledAt: localDate('2027-06-05T12:05')}));
    const tree = await render();

    expect(dateTimeLabels(tree.root)).toEqual(['Jun 5, 2027', '12:05 PM']);
  });

  it('crash for a live instance without scheduledAt (window check)', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    setInstance(makeInstance({scheduledAt: undefined}));

    await expect(render()).rejects.toThrow(TypeError);
  });

  it('fall back to now for a cancelled instance without scheduledAt', async () => {
    setInstance(makeInstance({scheduledAt: undefined, isCancelled: true}));
    const tree = await render();

    expect(dateTimeLabels(tree.root)).toEqual(['Jan 10, 2027', '9:00 AM']);
    expect(await savedISO(tree)).toBe(DEFAULT_NOW);
  });
});

describe('picking a date keeps the local time of day', () => {
  it.each([
    // zone, scheduled (local), picked (local), saved instant
    [
      'America/Chicago',
      '2027-01-20T13:00',
      '2027-02-05T08:15',
      '2027-02-05T19:00:00.000Z',
    ],
    [
      'America/Chicago',
      '2027-01-20T20:00',
      '2027-02-01T09:00',
      '2027-02-02T02:00:00.000Z',
    ],
    [
      'Asia/Tokyo',
      '2027-01-21T04:00',
      '2027-02-01T12:00',
      '2027-01-31T19:00:00.000Z',
    ],
    [
      'Asia/Tokyo',
      '2027-01-20T23:30',
      '2027-01-25T00:10',
      '2027-01-25T14:30:00.000Z',
    ],
    ['UTC', '2027-01-20T19:00', '2027-02-01T23:59', '2027-02-01T19:00:00.000Z'],
    [
      'America/Chicago',
      '2027-01-31T13:00',
      '2027-02-28T10:00',
      '2027-02-28T19:00:00.000Z',
    ],
  ])('%s: %s picked %s saves %s', async (zone, scheduled, picked, saved) => {
    useZone(zone);
    setInstance(makeInstance({scheduledAt: localDate(scheduled)}));
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', localDate(picked));

    expect(await savedISO(tree)).toBe(saved);
  });

  it('crosses into DST at the same wall time', async () => {
    setInstance(makeInstance({scheduledAt: localDate('2027-03-10T13:00')}));
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', localDate('2027-03-20T09:00'));

    expect(dateTimeLabels(tree.root)).toEqual(['Mar 20, 2027', '1:00 PM']);
    expect(await savedISO(tree)).toBe('2027-03-20T18:00:00.000Z');
  });

  it('moves a time skipped by spring-forward an hour later', async () => {
    setInstance(makeInstance({scheduledAt: localDate('2027-03-07T02:30')}));
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', localDate('2027-03-14T12:00'));

    expect(dateTimeLabels(tree.root)).toEqual(['Mar 14, 2027', '3:30 AM']);
    expect(await savedISO(tree)).toBe('2027-03-14T08:30:00.000Z');
  });

  it('takes the first of a time repeated by fall-back', async () => {
    setInstance(makeInstance({scheduledAt: localDate('2027-11-06T01:30')}));
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', localDate('2027-11-07T12:00'));

    expect(dateTimeLabels(tree.root)).toEqual(['Nov 7, 2027', '1:30 AM']);
    expect(await savedISO(tree)).toBe('2027-11-07T06:30:00.000Z');
  });
});

describe('picking a time keeps the local date', () => {
  it.each([
    [
      'America/Chicago',
      '2027-01-20T13:00',
      '2027-05-01T19:45',
      '2027-01-21T01:45:00.000Z',
    ],
    [
      'Asia/Tokyo',
      '2027-01-21T04:00',
      '2027-01-21T00:00',
      '2027-01-20T15:00:00.000Z',
    ],
    ['UTC', '2027-01-20T19:00', '2027-01-19T06:05', '2027-01-20T06:05:00.000Z'],
  ])('%s: %s picked %s saves %s', async (zone, scheduled, picked, saved) => {
    useZone(zone);
    setInstance(makeInstance({scheduledAt: localDate(scheduled)}));
    const tree = await render();
    await openTimePicker(tree.root);
    await pick(tree.root, 'time', localDate(picked));

    expect(await savedISO(tree)).toBe(saved);
  });

  it('keeps the scheduled seconds and milliseconds, not the picked ones', async () => {
    setInstance(
      makeInstance({scheduledAt: new Date('2027-01-20T19:00:30.250Z')}),
    );
    const tree = await render();
    await openTimePicker(tree.root);
    await pick(tree.root, 'time', new Date('2027-01-20T20:15:45.999Z'));

    expect(await savedISO(tree)).toBe('2027-01-20T20:15:30.250Z');
  });

  it('moves a picked time inside the spring-forward gap an hour later', async () => {
    setInstance(makeInstance({scheduledAt: localDate('2027-03-14T00:30')}));
    const tree = await render();
    await openTimePicker(tree.root);
    await pick(tree.root, 'time', new Date('2027-03-13T08:30:00.000Z'));

    expect(dateTimeLabels(tree.root)).toEqual(['Mar 14, 2027', '3:30 AM']);
    expect(await savedISO(tree)).toBe('2027-03-14T08:30:00.000Z');
  });

  it('applies a date pick then a time pick together', async () => {
    const tree = await render();
    await openDatePicker(tree.root);
    await pick(tree.root, 'date', localDate('2027-02-05T08:00'));
    await openTimePicker(tree.root);
    await pick(tree.root, 'time', localDate('2027-01-01T18:30'));

    expect(dateTimeLabels(tree.root)).toEqual(['Feb 5, 2027', '6:30 PM']);
    expect(picker(tree.root, 'time')!.props.value.toISOString()).toBe(
      '2027-02-06T00:30:00.000Z',
    );
    expect(await savedISO(tree)).toBe('2027-02-06T00:30:00.000Z');
  });
});

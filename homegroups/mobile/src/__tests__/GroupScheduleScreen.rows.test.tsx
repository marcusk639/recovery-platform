import {
  byTestID,
  meeting,
  render,
  resetState,
  setUp,
  testIDs,
  texts,
} from './groupScheduleHarness';
import type {ReactTestInstance} from 'react-test-renderer';

// Characterization tests: pin every string a template row can show and the
// template sort order.
setUp();

const row = (root: ReactTestInstance, id: string) => byTestID(root, id)[0];
const templateRow = async (fields: Record<string, unknown>) => {
  resetState({meetings: [meeting(fields)]});
  return texts(row((await render()).root, `meeting-item-${fields.id ?? 'm1'}`));
};

describe('GroupScheduleScreen — template rows', () => {
  it('shows the day upper-cased, the time, the name and the location', async () => {
    expect(await templateRow({locationName: 'St. Mark Hall'})).toEqual([
      'TUESDAY',
      '7:30 PM',
      'Tuesday Night Group',
      'St. Mark Hall',
    ]);
  });

  it.each([
    ['19:30', '7:30 PM'],
    ['19:30:00', '7:30 PM'],
    ['07:05 AM', '7:05 AM'],
    ['12:00', '12:00 PM'],
    ['00:15', '12:15 AM'],
    ['garbage', 'Time TBD'],
    ['', 'Time TBD'],
    [undefined, 'Time TBD'],
    // Pinned bug: non-strict parsing reads "7:30 PM" with the 24-hour format
    // first, drops the meridiem and shows the morning.
    ['7:30 PM', '7:30 AM'],
    ['12:00 AM', '12:00 PM'],
  ])('time %p shows %p', async (time, shown) => {
    expect((await templateRow({time}))[1]).toBe(shown);
  });

  it.each([
    ['', 'TBD'],
    [undefined, 'TBD'],
    ['Monday', 'MONDAY'],
    ['funday', 'FUNDAY'],
  ])('day %p shows %p', async (day, shown) => {
    expect((await templateRow({day}))[0]).toBe(shown);
  });

  it.each([
    [
      'online wins over everything',
      {online: true, locationName: 'Hall', address: '1 Main'},
      'Online Meeting',
    ],
    ['locationName first', {locationName: 'Hall', address: '1 Main'}, 'Hall'],
    ['then address', {address: '1 Main'}, '1 Main'],
    ['else Location TBD', {}, 'Location TBD'],
    [
      'online false is not online',
      {online: false, address: '1 Main'},
      '1 Main',
    ],
  ])('location: %s', async (_label, fields, shown) => {
    expect((await templateRow(fields))[3]).toBe(shown);
  });

  it('ignores the template location field on the row', async () => {
    expect((await templateRow({location: 'Church'}))[3]).toBe('Location TBD');
  });

  it('shows a step badge for a step study with a current step', async () => {
    expect(await templateRow({format: 'step_study', currentStep: 4})).toContain(
      'Step 4',
    );
  });

  it.each([
    ['no current step', {format: 'step_study'}],
    ['current step 0', {format: 'step_study', currentStep: 0}],
    ['another format', {format: 'discussion', currentStep: 4}],
  ])('shows no step badge with %s', async (_label, fields) => {
    expect((await templateRow(fields)).some(t => t.startsWith('Step'))).toBe(
      false,
    );
  });

  it('a numeric day crashes the screen', async () => {
    // Pinned bug: formatDayAndTime handles numeric days but the row calls
    // day.toUpperCase() first.
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resetState({meetings: [meeting({day: 3})]});
    await expect(render()).rejects.toThrow(/toUpperCase is not a function/);
  });
});

describe('GroupScheduleScreen — template order', () => {
  it('sorts Sunday first, then by time, unknown days last', async () => {
    resetState({
      meetings: [
        meeting({id: 'sat', day: 'saturday', time: '09:00'}),
        meeting({id: 'odd', day: 'funday', time: '06:00'}),
        meeting({id: 'tue-late', day: 'Tuesday', time: '20:00'}),
        meeting({id: 'none', day: '', time: '05:00'}),
        meeting({id: 'tue-early', day: 'tuesday', time: '07:00 AM'}),
        meeting({id: 'sun', day: 'sunday', time: '18:00'}),
      ],
    });
    const ids = testIDs((await render()).root).filter(id =>
      id.startsWith('meeting-item-'),
    );
    expect(ids).toEqual([
      'meeting-item-sun',
      'meeting-item-tue-early',
      'meeting-item-tue-late',
      'meeting-item-sat',
      'meeting-item-none',
      'meeting-item-odd',
    ]);
  });

  it('sorts unparseable and missing times as midnight', async () => {
    resetState({
      meetings: [
        meeting({id: 'a', time: '01:00'}),
        meeting({id: 'b', time: 'garbage'}),
        meeting({id: 'c', time: undefined}),
      ],
    });
    const ids = testIDs((await render()).root).filter(id =>
      id.startsWith('meeting-item-'),
    );
    expect(ids).toEqual(['meeting-item-b', 'meeting-item-c', 'meeting-item-a']);
  });

  it('sorts "7:30 PM" as the morning, matching what it shows', async () => {
    resetState({
      meetings: [
        meeting({id: 'nine', time: '09:00'}),
        meeting({id: 'pm', time: '7:30 PM'}),
      ],
    });
    const ids = testIDs((await render()).root).filter(id =>
      id.startsWith('meeting-item-'),
    );
    expect(ids).toEqual(['meeting-item-pm', 'meeting-item-nine']);
  });

  it('does not reorder the store array', async () => {
    const meetings = [
      meeting({id: 'b', day: 'friday'}),
      meeting({id: 'a', day: 'monday'}),
    ];
    resetState({meetings});
    await render();
    expect(meetings.map(m => m.id)).toEqual(['b', 'a']);
  });
});

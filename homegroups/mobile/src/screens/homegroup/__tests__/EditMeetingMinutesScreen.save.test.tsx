/**
 * EditMeetingMinutesScreen: the exact saveMeetingMinutes payload Save Draft
 * sends. Parsing of the attendance count and treasury amounts, which blank
 * fields are dropped, and when the treasury report is sent at all.
 */
import {
  GROUP_ID,
  MEETING_ID,
  RECORD,
  fullRecord,
  getOpLog,
  render,
  savedPayloads,
  seedDoc,
  setUp,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  input,
  pressID,
  switches,
  toggle,
  treasuryInput,
  type,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

const save = (root: Parameters<typeof pressID>[0]) =>
  pressID(root, 'save-minutes-button');

describe('payload', () => {
  it('sends the blank defaults for new minutes', async () => {
    const tree = await render();
    await save(tree.root);
    expect(savedPayloads()).toEqual([
      {
        businessMeetingId: MEETING_ID,
        groupId: GROUP_ID,
        minutes: {
          chair: '',
          secretary: '',
          attendanceCount: 0,
          memberQuorum: false,
          openingPrayer: true,
          closingPrayer: true,
          agendaItems: [],
          decisions: [],
        },
      },
    ]);
    const {minutes} = savedPayloads()[0];
    expect(minutes.treasuryReport).toBeUndefined();
    expect(minutes.openedAt).toBeUndefined();
  });

  it('round-trips a stored record unchanged', async () => {
    const record = fullRecord();
    seedDoc(RECORD, record);
    const tree = await render();
    await save(tree.root);
    expect(savedPayloads()[0]).toEqual({
      businessMeetingId: MEETING_ID,
      groupId: GROUP_ID,
      minutes: record,
    });
    expect(getOpLog()).toEqual([
      {op: 'get', path: RECORD},
      expect.objectContaining({op: 'call', path: 'saveMeetingMinutes'}),
    ]);
  });

  it('sends the typed values without trimming', async () => {
    const tree = await render();
    const root = tree.root;
    await type(input(root, 'Chair name'), ' Test Chair A ');
    await type(input(root, 'Secretary name'), 'Test Secretary B');
    await type(input(root, '0'), '15');
    await type(input(root, '7:32 PM'), '7:30 PM');
    await type(input(root, '8:15 PM'), '8:30 PM');
    await toggle(switches(root)[0], true);
    await toggle(switches(root)[1], false);
    await toggle(switches(root)[2], false);
    await type(input(root, 'Location...'), 'Test Room 3');
    await type(input(root, 'Any announcements...'), 'Test ann');
    await save(root);
    expect(savedPayloads()[0].minutes).toEqual({
      chair: ' Test Chair A ',
      secretary: 'Test Secretary B',
      attendanceCount: 15,
      memberQuorum: true,
      openedAt: '7:30 PM',
      closedAt: '8:30 PM',
      openingPrayer: false,
      closingPrayer: false,
      agendaItems: [],
      decisions: [],
      nextMeetingLocation: 'Test Room 3',
      announcements: 'Test ann',
    });
  });

  it.each([
    ['', 0],
    ['abc', 0],
    ['12abc', 12],
    ['3.7', 3],
    ['-2', -2],
    ['0', 0],
  ])('parses attendance %p as %p', async (typed, sent) => {
    const tree = await render();
    await type(input(tree.root, '0'), typed);
    await save(tree.root);
    expect(savedPayloads()[0].minutes.attendanceCount).toBe(sent);
  });

  it('drops cleared times, location and announcements', async () => {
    seedDoc(RECORD, fullRecord());
    const tree = await render();
    const root = tree.root;
    await type(input(root, '7:32 PM'), '');
    await type(input(root, '8:15 PM'), '');
    await type(input(root, 'Location...'), '');
    await type(input(root, 'Any announcements...'), '');
    await save(root);
    const {minutes} = savedPayloads()[0];
    expect(minutes.openedAt).toBeUndefined();
    expect(minutes.closedAt).toBeUndefined();
    expect(minutes.nextMeetingLocation).toBeUndefined();
    expect(minutes.announcements).toBeUndefined();
  });
});

describe('treasury report', () => {
  it('parses every amount as a float and falls back to 0', async () => {
    const tree = await render();
    const root = tree.root;
    await type(treasuryInput(root, 'opening'), '100.50');
    await type(treasuryInput(root, 'collection'), '12.3abc');
    await type(treasuryInput(root, 'expenses'), 'abc');
    await type(treasuryInput(root, 'closing'), '-4');
    await save(root);
    expect(savedPayloads()[0].minutes.treasuryReport).toEqual({
      openingBalance: 100.5,
      collection7thTradition: 12.3,
      expenses: 0,
      closingBalance: -4,
      prudentReserve: 0,
    });
    expect(savedPayloads()[0].minutes.treasuryReport.notes).toBeUndefined();
  });

  it.each(['opening', 'collection', 'expenses', 'closing'] as const)(
    'is sent when only the %s field is filled',
    async which => {
      const tree = await render();
      await type(treasuryInput(tree.root, which), '0');
      await save(tree.root);
      expect(savedPayloads()[0].minutes.treasuryReport).toEqual({
        openingBalance: 0,
        collection7thTradition: 0,
        expenses: 0,
        closingBalance: 0,
        prudentReserve: 0,
      });
    },
  );

  it('is dropped when only the prudent reserve and notes are filled', async () => {
    const tree = await render();
    await type(treasuryInput(tree.root, 'reserve'), '75');
    await type(input(tree.root, 'Optional notes...'), 'Test note');
    await save(tree.root);
    expect(savedPayloads()[0].minutes.treasuryReport).toBeUndefined();
  });

  it('carries the prudent reserve and notes when a balance is filled', async () => {
    const tree = await render();
    await type(treasuryInput(tree.root, 'closing'), '20');
    await type(treasuryInput(tree.root, 'reserve'), '75.25');
    await type(input(tree.root, 'Optional notes...'), 'Test note');
    await save(tree.root);
    expect(savedPayloads()[0].minutes.treasuryReport).toEqual({
      openingBalance: 0,
      collection7thTradition: 0,
      expenses: 0,
      closingBalance: 20,
      prudentReserve: 75.25,
      notes: 'Test note',
    });
  });

  it('is dropped on resave when every stored amount was zero', async () => {
    seedDoc(RECORD, {
      treasuryReport: {
        openingBalance: 0,
        collection7thTradition: 0,
        expenses: 0,
        closingBalance: 0,
        prudentReserve: 0,
      },
    });
    const tree = await render();
    await save(tree.root);
    expect(savedPayloads()[0].minutes.treasuryReport).toBeUndefined();
  });
});

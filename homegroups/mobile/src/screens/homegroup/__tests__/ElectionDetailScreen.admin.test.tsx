/**
 * ElectionDetailScreen characterization: who sees the admin actions, and the
 * openElectionVoting / closeElection confirmations and callables.
 */
import {act} from 'react-test-renderer';
import {
  alerts,
  baseElection,
  failNext,
  flush,
  getOpLog,
  holdLoads,
  pressAlertButton,
  READ,
  renderScreen,
  resetHarness,
  seedDoc,
} from '../../../__tests__/electionDetailHarness';
import {
  buttonLabels,
  flat,
  hasText,
  isDisabled,
  press,
  pressableFor,
} from '../../../__tests__/electionDetailQueries';

afterEach(() => jest.restoreAllMocks());

const OPEN = 'Close Nominations & Open Voting';
const REVEAL = 'Close Election & Reveal Results';
const ASSIGN = 'Close & Auto-Assign Winner';
const voting = () => baseElection({status: 'voting_open'});

describe('who sees the admin actions', () => {
  it.each([
    ['a group admin', {admin: true}, true],
    ['a member who is not an admin', {admin: false}, false],
    ['a signed-out user', {uid: null}, false],
    ['anyone when the group is not loaded', {admin: true, group: undefined}, false],
    ['anyone when the group has no admins list', {group: {id: 'g1'}}, false],
  ])('%s: %s', async (_label, opts, shown) => {
    resetHarness(opts as Parameters<typeof resetHarness>[0]);
    const nominations = await renderScreen();
    expect(hasText(nominations.root, 'Admin Actions')).toBe(shown);
    expect(hasText(nominations.root, OPEN)).toBe(shown);

    const ballot = await renderScreen(voting());
    expect(hasText(ballot.root, REVEAL)).toBe(shown);
    expect(hasText(ballot.root, ASSIGN)).toBe(shown);
  });

  it('treats a signed-out user as an admin when admins lists ""', async () => {
    resetHarness({uid: null, group: {id: 'g1', admins: ['']}});
    const tree = await renderScreen();

    expect(hasText(tree.root, OPEN)).toBe(true);
  });

  it('shows the admin buttons below the ballot, close-only first', async () => {
    resetHarness({admin: true});
    const tree = await renderScreen(voting());
    const labels = buttonLabels(tree.root);

    expect(labels.slice(-2)).toEqual([REVEAL, ASSIGN]);
    expect(flat(pressableFor(tree.root, REVEAL)).backgroundColor).toBe(
      '#FF5722',
    );
    expect(flat(pressableFor(tree.root, ASSIGN)).backgroundColor).toBe(
      '#388E3C',
    );
  });
});

describe('opening voting', () => {
  beforeEach(() => resetHarness({admin: true}));

  it('asks for confirmation first', async () => {
    const tree = await renderScreen();
    await press(tree.root, OPEN);

    expect(alerts()).toHaveLength(1);
    const [title, message, buttons] = alerts()[0];
    expect([title, message]).toEqual([
      'Open Voting',
      'Close nominations and open voting?',
    ]);
    expect(buttons.map((b: {text: string; style?: string}) => [b.text, b.style]))
      .toEqual([
        ['Cancel', 'cancel'],
        ['Open Voting', undefined],
      ]);
    expect(getOpLog()).toEqual([READ]);
  });

  it('does nothing on Cancel', async () => {
    const tree = await renderScreen();
    await press(tree.root, OPEN);
    await pressAlertButton('Cancel');

    expect(getOpLog()).toEqual([READ]);
  });

  it('calls openElectionVoting with the election and group, then reloads', async () => {
    const tree = await renderScreen();
    seedDoc('group_elections/e1', voting());
    await press(tree.root, OPEN);
    await pressAlertButton('Open Voting');

    expect(getOpLog()).toEqual([
      READ,
      {
        op: 'call',
        path: 'openElectionVoting',
        data: {electionId: 'e1', groupId: 'g1'},
      },
      READ,
    ]);
    expect(hasText(tree.root, 'Cast Your Vote')).toBe(true);
  });

  it('alerts the server message, or the fallback', async () => {
    const tree = await renderScreen();
    failNext('call', new Error('No nominees'), 'openElectionVoting');
    await press(tree.root, OPEN);
    await pressAlertButton('Open Voting');
    failNext('call', {}, 'openElectionVoting');
    await press(tree.root, OPEN);
    await pressAlertButton('Open Voting');

    expect(alerts().filter(a => a[0] === 'Error')).toEqual([
      ['Error', 'No nominees'],
      ['Error', 'Failed to open voting.'],
    ]);
    expect(getOpLog().filter(e => e.op === 'get')).toHaveLength(1);
  });

  it('disables the button until the reload finishes', async () => {
    const tree = await renderScreen();
    await press(tree.root, OPEN);
    const gate = holdLoads();
    const [, , buttons] = alerts()[0];
    await act(async () => {
      buttons[1].onPress();
      await flush();
    });

    expect(isDisabled(pressableFor(tree.root, OPEN))).toBe(true);
    await gate.release();
    expect(isDisabled(pressableFor(tree.root, OPEN))).toBe(false);
  });
});

describe('closing the election', () => {
  beforeEach(() => resetHarness({admin: true}));

  it.each([
    [REVEAL, 'Close election and reveal results?', false],
    [
      ASSIGN,
      'Close election and auto-assign the winner to the service position?',
      true,
    ],
  ])('"%s" confirms with "%s"', async (label, message, assignWinner) => {
    const tree = await renderScreen(voting());
    await press(tree.root, label);

    const [title, text, buttons] = alerts()[0];
    expect([title, text]).toEqual(['Close Election', message]);
    expect(buttons.map((b: {text: string; style?: string}) => [b.text, b.style]))
      .toEqual([
        ['Cancel', 'cancel'],
        ['Close Election', 'destructive'],
      ]);
    expect(getOpLog()).toEqual([READ]);

    await pressAlertButton('Close Election');
    expect(getOpLog()).toEqual([
      READ,
      {op: 'call', path: 'closeElection', data: {electionId: 'e1', assignWinner}},
      READ,
    ]);
  });

  it('does nothing on Cancel', async () => {
    const tree = await renderScreen(voting());
    await press(tree.root, ASSIGN);
    await pressAlertButton('Cancel');

    expect(getOpLog()).toEqual([READ]);
  });

  it('shows the results after the reload', async () => {
    const tree = await renderScreen(voting());
    seedDoc(
      'group_elections/e1',
      baseElection({
        status: 'closed',
        result: {
          winnerId: 'n-a',
          winnerName: 'Nominee A',
          counts: {'n-a': 1},
          totalVotes: 1,
          totalEligible: 3,
          tied: false,
        },
      }),
    );
    await press(tree.root, REVEAL);
    await pressAlertButton('Close Election');

    expect(hasText(tree.root, 'Results')).toBe(true);
    expect(hasText(tree.root, 'Cast Your Vote')).toBe(false);
  });

  it('alerts the server message, or the fallback, without reloading', async () => {
    const tree = await renderScreen(voting());
    failNext('call', new Error('Already closed'), 'closeElection');
    await press(tree.root, REVEAL);
    await pressAlertButton('Close Election');
    failNext('call', {}, 'closeElection');
    await press(tree.root, ASSIGN);
    await pressAlertButton('Close Election');

    expect(alerts().filter(a => a[0] === 'Error')).toEqual([
      ['Error', 'Already closed'],
      ['Error', 'Failed to close election.'],
    ]);
    expect(getOpLog().filter(e => e.op === 'get')).toHaveLength(1);
    expect(isDisabled(pressableFor(tree.root, REVEAL))).toBe(false);
  });

  it('disables both close buttons and the ballot until the reload finishes', async () => {
    const tree = await renderScreen(voting());
    await press(tree.root, REVEAL);
    const gate = holdLoads();
    const [, , buttons] = alerts()[0];
    await act(async () => {
      buttons[1].onPress();
      await flush();
    });

    expect(isDisabled(pressableFor(tree.root, REVEAL))).toBe(true);
    expect(isDisabled(pressableFor(tree.root, ASSIGN))).toBe(true);
    await gate.release();
    expect(isDisabled(pressableFor(tree.root, ASSIGN))).toBe(false);
  });
});

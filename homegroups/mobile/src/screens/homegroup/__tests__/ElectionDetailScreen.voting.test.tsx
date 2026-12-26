/**
 * ElectionDetailScreen characterization: the voting-open phase. The ballot,
 * which option reads as my vote, and the castElectionVote callable.
 */
import {TextInput} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';
import {
  alerts,
  baseElection,
  failNext,
  flush,
  getOpLog,
  holdLoads,
  nominee,
  READ,
  renderScreen,
  resetHarness,
  seedDoc,
} from '../../../__tests__/electionDetailHarness';
import {
  byTestID,
  flat,
  hasText,
  isDisabled,
  press,
  texts,
} from '../../../__tests__/electionDetailQueries';

beforeEach(() => resetHarness());
afterEach(() => jest.restoreAllMocks());

const voting = (fields: Record<string, unknown> = {}) =>
  baseElection({status: 'voting_open', ...fields});
const HINT = 'You voted — tap another to change';
const option = (root: ReactTestInstance, uid: string) =>
  byTestID(root, `vote-option-${uid}`)[0];

/** The option's radio ring, inner dot count and name style. */
function optionLook(root: ReactTestInstance, uid: string) {
  const node = option(root, uid);
  const views = node.findAll(n => n.type === 'View');
  const ring = views.find(v => flat(v).borderRadius === 10)!;
  const name = node.findAll(n => n.type === 'Text')[0];
  return {
    box: flat(node),
    ring: flat(ring).borderColor,
    dots: ring.findAll(n => n.type === 'View' && n !== ring).length,
    name: flat(name),
  };
}

describe('ballot', () => {
  it('lists one option per non-withdrawn nominee, by testID', async () => {
    const tree = await renderScreen(
      voting({
        nominees: [
          nominee('n-a'),
          nominee('n-b', {withdrawn: true}),
          nominee('n-c'),
        ],
      }),
    );

    expect(hasText(tree.root, 'Cast Your Vote')).toBe(true);
    expect(byTestID(tree.root, 'vote-option-n-a')).toHaveLength(1);
    expect(byTestID(tree.root, 'vote-option-n-b')).toHaveLength(0);
    expect(byTestID(tree.root, 'vote-option-n-c')).toHaveLength(1);
    expect(texts(tree.root)).toContain('Nominee C');
  });

  it('shows the statement in quotes on at most two lines', async () => {
    const tree = await renderScreen(
      voting({
        nominees: [nominee('n-a', {nomineeStatement: 'Long statement'})],
      }),
    );
    const [statement] = tree.root.findAll(
      n => n.type === 'Text' && n.props.numberOfLines === 2,
    );

    expect(texts(option(tree.root, 'n-a'))).toEqual([
      'Nominee A',
      '"Long statement"',
    ]);
    expect(statement).toBeDefined();
  });

  it('has no nomination form or nominee list while voting', async () => {
    const tree = await renderScreen(voting());

    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
    expect(byTestID(tree.root, 'nominate-self-button')).toHaveLength(0);
    expect(texts(tree.root).some(t => t.startsWith('Nominees'))).toBe(false);
  });

  it('shows just the title when nobody is standing', async () => {
    const tree = await renderScreen(voting({nominees: []}));

    expect(texts(tree.root)).toEqual(['Cast Your Vote']);
  });
});

describe('my vote', () => {
  it('highlights the nominee I voted for and shows the change hint', async () => {
    const tree = await renderScreen(voting({votes: {me: 'n-b', other: 'n-a'}}));

    expect(optionLook(tree.root, 'n-b')).toEqual({
      box: expect.objectContaining({
        borderColor: '#2196F3',
        backgroundColor: '#E3F2FD',
      }),
      ring: '#2196F3',
      dots: 1,
      name: expect.objectContaining({color: '#1565C0', fontWeight: '600'}),
    });
    expect(optionLook(tree.root, 'n-a')).toEqual({
      box: expect.objectContaining({
        borderColor: '#E0E0E0',
        backgroundColor: '#FFFFFF',
      }),
      ring: '#9E9E9E',
      dots: 0,
      name: {fontSize: 15, color: '#424242'},
    });
    expect(hasText(tree.root, HINT)).toBe(true);
  });

  it('ignores other members votes when I have not voted', async () => {
    const tree = await renderScreen(voting({votes: {other: 'n-a'}}));

    expect(optionLook(tree.root, 'n-a').dots).toBe(0);
    expect(hasText(tree.root, HINT)).toBe(false);
  });

  it('treats a missing votes map as no vote', async () => {
    const rest: Record<string, unknown> = voting();
    delete rest.votes;
    const tree = await renderScreen(rest);

    expect(hasText(tree.root, HINT)).toBe(false);
  });

  it('shows the hint for a vote whose nominee has withdrawn', async () => {
    const tree = await renderScreen(
      voting({
        nominees: [nominee('n-a'), nominee('n-b', {withdrawn: true})],
        votes: {me: 'n-b'},
      }),
    );

    expect(optionLook(tree.root, 'n-a').dots).toBe(0);
    expect(hasText(tree.root, HINT)).toBe(true);
  });

  it('shows no selection or hint when signed out', async () => {
    resetHarness({uid: null});
    const tree = await renderScreen(voting({votes: {me: 'n-a'}}));

    expect(optionLook(tree.root, 'n-a').dots).toBe(0);
    expect(hasText(tree.root, HINT)).toBe(false);
  });
});

describe('casting a vote', () => {
  it('calls castElectionVote with the tapped nominee, then reloads', async () => {
    const tree = await renderScreen(voting());
    seedDoc('group_elections/e1', voting({votes: {me: 'n-b'}}));
    await press(tree.root, 'vote-option-n-b');

    expect(getOpLog()).toEqual([
      READ,
      {
        op: 'call',
        path: 'castElectionVote',
        data: {electionId: 'e1', nomineeUserId: 'n-b'},
      },
      READ,
    ]);
    expect(optionLook(tree.root, 'n-b').dots).toBe(1);
    expect(alerts()).toEqual([]);
  });

  it('lets me re-tap to change my vote', async () => {
    const tree = await renderScreen(voting({votes: {me: 'n-b'}}));
    await press(tree.root, 'vote-option-n-a');

    expect(getOpLog()[1].data).toEqual({
      electionId: 'e1',
      nomineeUserId: 'n-a',
    });
  });

  it('casts even when signed out (the server decides)', async () => {
    resetHarness({uid: null});
    const tree = await renderScreen(voting());
    await press(tree.root, 'vote-option-n-a');

    expect(getOpLog()[1].path).toBe('castElectionVote');
  });

  it('alerts the server message and does not reload on failure', async () => {
    const tree = await renderScreen(voting());
    failNext('call', new Error('Not a member'), 'castElectionVote');
    await press(tree.root, 'vote-option-n-a');

    expect(alerts()).toEqual([['Error', 'Not a member']]);
    expect(getOpLog()).toHaveLength(2);
    expect(isDisabled(option(tree.root, 'n-a'))).toBe(false);
  });

  it('falls back to "Failed to cast vote." without a message', async () => {
    const tree = await renderScreen(voting());
    failNext('call', {message: ''}, 'castElectionVote');
    await press(tree.root, 'vote-option-n-a');

    expect(alerts()).toEqual([['Error', 'Failed to cast vote.']]);
  });

  it('disables every option until the reload finishes', async () => {
    const tree = await renderScreen(voting());
    const gate = holdLoads();
    await act(async () => {
      option(tree.root, 'n-a').props.onClick();
      await flush();
    });

    expect(isDisabled(option(tree.root, 'n-a'))).toBe(true);
    expect(isDisabled(option(tree.root, 'n-b'))).toBe(true);

    await gate.release();
    expect(isDisabled(option(tree.root, 'n-a'))).toBe(false);
    expect(isDisabled(option(tree.root, 'n-b'))).toBe(false);
  });
});

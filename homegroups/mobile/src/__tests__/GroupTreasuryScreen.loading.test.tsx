import {Alert, RefreshControl} from 'react-native';
import type {ReactTestRenderer} from 'react-test-renderer';
import {
  act,
  asAdmin,
  has,
  mockDispatch,
  mockState,
  render,
  rerender,
  resetState,
  setUp,
  texts,
  tx,
} from './groupTreasuryHarness';

// Characterization tests: pin what the screen fetches, when it shows the
// loading view, how refresh behaves and how errors surface.
setUp();

let alert: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

const actions = () => mockDispatch.mock.calls.map(c => c[0]);
const LOADING = 'Loading treasury data...';
const refreshControl = (tree: ReactTestRenderer) =>
  tree.root.findByType(RefreshControl);

describe('GroupTreasuryScreen — fetching on mount', () => {
  it('fetches positions, empty transactions and handoffs, in order', async () => {
    await render();
    expect(actions()).toEqual([
      {type: 'positions/fetch', id: 'g1'},
      {type: 'transactions/fetch', arg: {groupId: 'g1'}},
      {type: 'handoff/fetchPending', uid: 'user1'},
      {type: 'handoff/fetchAccepted', uid: 'user1'},
    ]);
  });

  it('fetches the group, transactions and stats when none are loaded', async () => {
    resetState({group: undefined, stats: undefined});
    await render();
    expect(actions()).toEqual([
      {type: 'groups/fetchById', id: 'g1'},
      {type: 'positions/fetch', id: 'g1'},
      {type: 'transactions/fetch', arg: {groupId: 'g1'}},
      {type: 'treasury/fetch', id: 'g1'},
      {type: 'handoff/fetchPending', uid: 'user1'},
      {type: 'handoff/fetchAccepted', uid: 'user1'},
    ]);
  });

  it('refetches anything whose status is idle, even if cached', async () => {
    resetState({
      transactions: [tx({})],
      groupsStatus: 'idle',
      transactionsStatus: 'idle',
      treasuryStatus: 'idle',
    });
    await render();
    expect(actions().map(a => a.type)).toEqual([
      'groups/fetchById',
      'positions/fetch',
      'transactions/fetch',
      'treasury/fetch',
      'handoff/fetchPending',
      'handoff/fetchAccepted',
    ]);
  });

  it('skips transactions when some are loaded and the status is not idle', async () => {
    resetState({transactions: [tx({})]});
    await render();
    expect(actions().map(a => a.type)).not.toContain('transactions/fetch');
  });

  it('does not refetch on a re-render with the same group and user', async () => {
    const tree = await render();
    mockDispatch.mockClear();
    await rerender(tree);
    expect(actions()).toEqual([]);
  });

  it('alerts and fetches nothing when signed out, then shows the member view', async () => {
    resetState({currentUser: null});
    const root = (await render()).root;
    expect(alert).toHaveBeenCalledWith(
      'Error',
      'You must be logged in to view treasury',
    );
    expect(actions()).toEqual([]);
    expect(has(root, 'treasury-ask-admin-upgrade-button')).toBe(true);
  });
});

describe('GroupTreasuryScreen — loading view', () => {
  it.each([
    ['groups loading', {groupsStatus: 'loading'}],
    ['transactions loading', {transactionsStatus: 'loading'}],
    ['treasury loading', {treasuryStatus: 'loading'}],
    ['no group', {group: undefined}],
    ['no stats', {stats: undefined}],
  ])('shows only the spinner when %s', async (_, overrides) => {
    resetState(overrides as any);
    const root = (await render()).root;
    expect(texts(root)).toEqual([LOADING]);
    expect(has(root, 'group-treasury-screen-g1')).toBe(false);
  });

  it('keeps spinning after a failed stats load, behind an error alert', async () => {
    resetState({
      stats: undefined,
      treasuryStatus: 'failed',
      treasuryError: 'x',
    });
    const root = (await render()).root;
    expect(texts(root)).toEqual([LOADING]);
    expect(alert).toHaveBeenCalledWith('Error', 'x');
  });

  it('marks the screen with its group testID once loaded', async () => {
    expect(has((await render()).root, 'group-treasury-screen-g1')).toBe(true);
  });
});

describe('GroupTreasuryScreen — refresh', () => {
  it('is not refreshing once loaded', async () => {
    expect(refreshControl(await render()).props.refreshing).toBe(false);
  });

  it('does nothing on pull when transactions and stats are cached', async () => {
    resetState({transactions: [tx({})]});
    const tree = await render();
    mockDispatch.mockClear();
    await act(async () => refreshControl(tree).props.onRefresh());
    expect(actions()).toEqual([]);
  });

  it('refetches only transactions on pull when the list is empty', async () => {
    const tree = await render();
    mockDispatch.mockClear();
    await act(async () => refreshControl(tree).props.onRefresh());
    expect(actions()).toEqual([
      {type: 'transactions/fetch', arg: {groupId: 'g1'}},
    ]);
  });

  it('swaps the whole screen for the spinner while a refresh loads', async () => {
    const tree = await render();
    mockState.transactionsStatus = 'loading';
    await rerender(tree);
    expect(texts(tree.root)).toEqual([LOADING]);
    expect(tree.root.findAllByType(RefreshControl)).toHaveLength(0);
  });
});

describe('GroupTreasuryScreen — errors', () => {
  it.each([
    [{groupsError: 'g', transactionsError: 't', treasuryError: 's'}, 'g'],
    [{transactionsError: 't', treasuryError: 's'}, 't'],
    [{treasuryError: 's'}, 's'],
  ])('alerts the first error of %p', async (errors, shown) => {
    resetState(errors);
    await render();
    expect(alert.mock.calls).toEqual([['Error', shown]]);
  });

  it('alerts again when a new error arrives', async () => {
    const tree = await render();
    mockState.transactionsError = 'later';
    await rerender(tree);
    expect(alert.mock.calls).toEqual([['Error', 'later']]);
  });
});

describe('GroupTreasuryScreen — crashes on incomplete documents', () => {
  // Pinned, not endorsed: the screen does not guard these fields.
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  // Pin which property access fails, not just that something threw.
  const crash = () =>
    render().then(
      () => undefined,
      (e: unknown) => e,
    );

  it('throws when the stats have no prudentReserve', async () => {
    resetState({stats: {...mockState.stats, prudentReserve: undefined}});
    const error = await crash();
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(/\bundefined\b.*'toFixed'/);
  });

  it('throws when the group has no admins array', async () => {
    asAdmin({group: {id: 'g1', treasurers: []}});
    const error = await crash();
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(/\bundefined\b.*'includes'/);
  });
});

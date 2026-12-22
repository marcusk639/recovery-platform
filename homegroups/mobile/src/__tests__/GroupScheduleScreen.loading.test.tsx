import {
  Alert,
  act,
  asAdmin,
  dispatched,
  fail,
  flush,
  meeting,
  mockDispatch,
  ok,
  render,
  resetState,
  setUp,
  testIDs,
  texts,
} from './groupScheduleHarness';
import type {ReactTestInstance} from 'react-test-renderer';

// Characterization tests: pin the load sequence, its failure handling,
// pull-to-refresh and the two loading indicators.
setUp();

const LOAD = [
  {type: 'meetings/fetchGroupMeetings', arg: {groupId: 'g1', force: false}},
  {type: 'meetings/fetchUpcomingInstances', id: 'g1'},
  {type: 'groups/fetchById', id: 'g1'},
];
const LOAD_ERROR = [
  'Error',
  'Failed to load schedule data. Please try again later.',
];

const refreshControl = (root: ReactTestInstance) =>
  root.find(n => typeof n.props.onRefresh === 'function');

const spinners = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator');

/** Holds the next dispatch pending until the returned function is called. */
function holdNext() {
  let release!: () => void;
  mockDispatch.mockReturnValueOnce({
    unwrap: () => new Promise<void>(r => (release = r)),
  });
  return () => release();
}

describe('GroupScheduleScreen — loading', () => {
  it('fetches meetings, then instances, then the group, without force', async () => {
    await render();
    expect(dispatched()).toEqual(LOAD);
  });

  it('waits for each fetch before starting the next', async () => {
    const release = holdNext();
    await render();
    expect(dispatched()).toEqual([LOAD[0]]);
    await act(async () => {
      release();
      await flush();
    });
    expect(dispatched()).toEqual(LOAD);
  });

  it('shows the overlay and a refreshing control while loading', async () => {
    const release = holdNext();
    const root = (await render()).root;
    expect(texts(root)).toContain('Loading schedule...');
    expect(refreshControl(root).props.refreshing).toBe(true);
    await act(async () => {
      release();
      await flush();
    });
    expect(texts(root)).not.toContain('Loading schedule...');
    expect(refreshControl(root).props.refreshing).toBe(false);
  });

  it('keeps the content under the overlay when meetings are not loading', async () => {
    holdNext();
    const root = (await render()).root;
    expect(testIDs(root)).toContain('view-calendar-button');
    expect(spinners(root)).toHaveLength(1);
  });

  it('swaps the content for a spinner while meetings are loading', async () => {
    holdNext();
    resetState({meetingsStatus: 'loading', meetings: [meeting()]});
    const root = (await render()).root;
    expect(testIDs(root)).not.toContain('view-calendar-button');
    expect(testIDs(root)).not.toContain('meeting-item-m1');
    expect(spinners(root)).toHaveLength(2);
  });

  it('shows the content once loaded even if meetings still say loading', async () => {
    resetState({meetingsStatus: 'loading', meetings: [meeting()]});
    const root = (await render()).root;
    expect(testIDs(root)).toContain('meeting-item-m1');
    expect(spinners(root)).toHaveLength(0);
  });

  it('an admin still sees Add Meeting under the overlay', async () => {
    holdNext();
    asAdmin();
    expect(texts((await render()).root)).toContain('Add Meeting');
  });
});

describe('GroupScheduleScreen — load failures', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each([0, 1, 2])(
    'a failure at fetch %i alerts and skips the rest',
    async step => {
      mockDispatch.mockImplementation(() =>
        mockDispatch.mock.calls.length - 1 === step ? fail('boom') : ok,
      );
      const root = (await render()).root;
      expect(dispatched()).toEqual(LOAD.slice(0, step + 1));
      expect(Alert.alert).toHaveBeenCalledWith(...LOAD_ERROR);
      expect(texts(root)).not.toContain('Loading schedule...');
    },
  );

  it('a skipped (cached) meetings fetch is silent but skips the rest', async () => {
    // Pinned bug: while meetings are cached, instances and the group are never
    // refetched, on mount or on pull-to-refresh.
    mockDispatch.mockReturnValueOnce(fail({name: 'ConditionError'}));
    const root = (await render()).root;
    expect(dispatched()).toEqual([LOAD[0]]);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(texts(root)).not.toContain('Loading schedule...');
  });

  it('a skipped later fetch is silent too', async () => {
    mockDispatch
      .mockReturnValueOnce(ok)
      .mockReturnValueOnce(fail({name: 'ConditionError'}));
    await render();
    expect(dispatched()).toEqual(LOAD.slice(0, 2));
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('a rejected string (thunk rejectWithValue) still alerts', async () => {
    mockDispatch.mockReturnValueOnce(fail('Failed to fetch group meetings'));
    await render();
    expect(Alert.alert).toHaveBeenCalledWith(...LOAD_ERROR);
  });

  it('a null rejection still alerts', async () => {
    mockDispatch.mockReturnValueOnce(fail(null));
    await render();
    expect(Alert.alert).toHaveBeenCalledWith(...LOAD_ERROR);
  });
});

describe('GroupScheduleScreen — pull to refresh', () => {
  it('reloads everything without force', async () => {
    // Pinned bug: RefreshControl calls onRefresh() with no argument, so a pull
    // never forces the cached meetings fetch.
    const root = (await render()).root;
    mockDispatch.mockClear();
    await act(async () => {
      await refreshControl(root).props.onRefresh();
      await flush();
    });
    expect(dispatched()).toEqual(LOAD);
  });

  it('shows the full overlay during a refresh', async () => {
    const root = (await render()).root;
    const release = holdNext();
    let refreshing!: Promise<void>;
    await act(async () => {
      refreshing = refreshControl(root).props.onRefresh();
    });
    expect(texts(root)).toContain('Loading schedule...');
    await act(async () => {
      release();
      await refreshing;
    });
    expect(texts(root)).not.toContain('Loading schedule...');
  });
});

/**
 * GroupConscienceScreen: loading the votes, the loading/empty/error states,
 * pull to refresh and how votes are sorted into the two sections.
 */
import {
  mockFirestore,
  act,
  alertCalls,
  closedVote,
  deferred,
  flush,
  mockGetDocs,
  mockLoggerError,
  mockRouteParams,
  mockState,
  openVote,
  render,
  setUp,
  snapshotOf,
} from '../../../__tests__/groupConscienceHarness';
import {
  bareStrings,
  has,
  hasText,
  one,
  texts,
} from '../../../__tests__/groupConscienceQueries';

setUp();

const refreshControl = (tree: Awaited<ReturnType<typeof render>>) =>
  one(tree.root, 'group-conscience-screen').props.refreshControl;

describe('loading', () => {
  it('queries the group votes newest first', async () => {
    await render();
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    expect(mockGetDocs).toHaveBeenCalledWith({
      ref: {db: mockFirestore, path: 'group_conscience_votes'},
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'openedAt', 'desc'],
      ],
    });
  });

  it('queries by the route groupId', async () => {
    mockRouteParams.groupId = 'g-other';
    await render();
    expect(mockGetDocs.mock.calls[0][0].constraints[0]).toEqual([
      'where',
      'groupId',
      '==',
      'g-other',
    ]);
  });

  it('shows only a spinner until the query settles', async () => {
    const pending = deferred();
    mockGetDocs.mockReturnValueOnce(pending.promise);
    const tree = await render();
    expect(has(tree.root, 'group-conscience-screen')).toBe(false);
    expect(tree.root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(
      1,
    );
    expect(texts(tree.root)).toEqual([]);

    await act(async () => {
      pending.resolve(snapshotOf([openVote()]));
      await flush();
    });
    expect(has(tree.root, 'group-conscience-screen')).toBe(true);
    expect(has(tree.root, 'vote-v1')).toBe(true);
  });

  it('renders the page header once loaded', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Group Conscience')).toBe(true);
    expect(hasText(tree.root, 'Democratic voting for group decisions')).toBe(
      true,
    );
    expect(refreshControl(tree).props.refreshing).toBe(false);
  });
});

describe('empty state', () => {
  it('shows no active votes and no past section', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Active Votes (0)')).toBe(true);
    expect(one(tree.root, 'conscience-votes-empty')).toBeTruthy();
    expect(hasText(tree.root, 'No active votes at this time.')).toBe(true);
    expect(has(tree.root, 'conscience-votes-list')).toBe(false);
    expect(texts(tree.root).some(t => t.startsWith('Past Votes'))).toBe(false);
    expect(bareStrings(tree.root)).toEqual([]);
  });

  it('shows the empty state when only closed votes exist', async () => {
    mockState.votes = [closedVote()];
    const tree = await render();
    expect(has(tree.root, 'conscience-votes-empty')).toBe(true);
    expect(hasText(tree.root, 'Past Votes (1)')).toBe(true);
  });
});

describe('load failure', () => {
  it('logs, alerts and falls through to the empty screen', async () => {
    const failure = new Error('permission-denied');
    mockGetDocs.mockRejectedValueOnce(failure);
    const tree = await render();
    expect(mockLoggerError).toHaveBeenCalledWith('Error loading votes', failure);
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load votes. Please try again.'],
    ]);
    expect(has(tree.root, 'conscience-votes-empty')).toBe(true);
    expect(refreshControl(tree).props.refreshing).toBe(false);
  });

  it('keeps the votes already shown when a refresh fails', async () => {
    mockState.votes = [openVote()];
    const tree = await render();
    mockGetDocs.mockRejectedValueOnce(new Error('unavailable'));
    await act(async () => {
      await refreshControl(tree).props.onRefresh();
      await flush();
    });
    expect(has(tree.root, 'vote-v1')).toBe(true);
    expect(alertCalls()).toHaveLength(1);
  });
});

describe('pull to refresh', () => {
  it('re-runs the query and shows the new votes', async () => {
    const tree = await render();
    mockState.votes = [openVote({id: 'v9'})];
    await act(async () => {
      await refreshControl(tree).props.onRefresh();
      await flush();
    });
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
    expect(mockGetDocs.mock.calls[1][0]).toEqual(mockGetDocs.mock.calls[0][0]);
    expect(has(tree.root, 'vote-v9')).toBe(true);
    expect(hasText(tree.root, 'Active Votes (1)')).toBe(true);
  });

  it('shows the refresh spinner while the query is in flight', async () => {
    const tree = await render();
    const pending = deferred();
    mockGetDocs.mockReturnValueOnce(pending.promise);
    act(() => {
      refreshControl(tree).props.onRefresh();
    });
    expect(refreshControl(tree).props.refreshing).toBe(true);
    await act(async () => {
      pending.resolve(snapshotOf([]));
      await flush();
    });
    expect(refreshControl(tree).props.refreshing).toBe(false);
  });
});

describe('sorting votes into sections', () => {
  it('splits open and closed votes, keeping query order', async () => {
    mockState.votes = [
      openVote({id: 'v2'}),
      closedVote({id: 'c2'}),
      openVote({id: 'v1'}),
      closedVote({id: 'c1'}),
    ];
    const tree = await render();
    expect(hasText(tree.root, 'Active Votes (2)')).toBe(true);
    expect(hasText(tree.root, 'Past Votes (2)')).toBe(true);
    const list = one(tree.root, 'conscience-votes-list');
    expect(
      list
        .findAll(n => typeof n.type === 'string' && /^vote-/.test(n.props.testID))
        .map(n => n.props.testID),
    ).toEqual(['vote-v2', 'vote-v1']);
    expect(
      tree.root
        .findAll(
          n => typeof n.type === 'string' && /^vote-closed-/.test(n.props.testID),
        )
        .map(n => n.props.testID),
    ).toEqual(['vote-closed-c2', 'vote-closed-c1']);
    expect(has(tree.root, 'conscience-votes-empty')).toBe(false);
  });

  it('shows neither section for a vote of any other status', async () => {
    mockState.votes = [openVote({id: 'v3', status: 'draft'})];
    const tree = await render();
    expect(has(tree.root, 'vote-v3')).toBe(false);
    expect(has(tree.root, 'vote-closed-v3')).toBe(false);
    expect(hasText(tree.root, 'Active Votes (0)')).toBe(true);
    expect(texts(tree.root).some(t => t.startsWith('Past Votes'))).toBe(false);
  });

  it('uses the document id, not a field, as the vote id', async () => {
    mockState.votes = [openVote({id: 'doc-7'})];
    const tree = await render();
    expect(has(tree.root, 'vote-doc-7')).toBe(true);
    expect(has(tree.root, 'option-doc-7-Yes')).toBe(true);
  });
});

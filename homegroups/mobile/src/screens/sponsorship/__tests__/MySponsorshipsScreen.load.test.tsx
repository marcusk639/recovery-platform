/**
 * MySponsorshipsScreen: loading, the four Firestore reads, load failure,
 * pull-to-refresh, the empty state and the availability footer.
 */
import {
  ME,
  alertSpy,
  deferred,
  flush,
  act,
  has,
  iconNames,
  lastAlert,
  logger,
  mockGetDocs,
  mockState,
  pullToRefresh,
  refreshingProp,
  render,
  requestDoc,
  resetState,
  setUp,
  sponsorshipDoc,
  texts,
} from '../../../__tests__/mySponsorshipsHarness';

setUp();

const START = new Date(2026, 0, 15, 12);

describe('loading', () => {
  it('shows the spinner and text while the first read is pending', async () => {
    const pending = deferred();
    mockGetDocs.mockReturnValueOnce(pending.promise);
    const tree = await render();
    expect(texts(tree.root)).toEqual(['Loading sponsorships...']);
    expect(tree.root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(
      1,
    );
    expect(has(tree.root, 'my-sponsorships-list')).toBe(false);
  });

  it('stays on the spinner and reads nothing when no one is signed in', async () => {
    resetState({currentUser: null});
    const tree = await render();
    expect(mockGetDocs).not.toHaveBeenCalled();
    expect(texts(tree.root)).toEqual(['Loading sponsorships...']);
  });
});

describe('the four reads', () => {
  it('queries active sponsorships both ways, then pending requests both ways', async () => {
    await render();
    expect(mockGetDocs.mock.calls.map(c => c[0])).toEqual([
      {
        source: {kind: 'collection', name: 'sponsorships'},
        wheres: [
          {field: 'sponsorId', op: '==', value: ME},
          {field: 'status', op: '==', value: 'active'},
        ],
      },
      {
        source: {kind: 'collection', name: 'sponsorships'},
        wheres: [
          {field: 'sponseeId', op: '==', value: ME},
          {field: 'status', op: '==', value: 'active'},
        ],
      },
      {
        source: {kind: 'collectionGroup', name: 'sponsorshipRequests'},
        wheres: [
          {field: 'sponsorId', op: '==', value: ME},
          {field: 'status', op: '==', value: 'pending'},
        ],
      },
      {
        source: {kind: 'collectionGroup', name: 'sponsorshipRequests'},
        wheres: [
          {field: 'sponseeId', op: '==', value: ME},
          {field: 'status', op: '==', value: 'pending'},
        ],
      },
    ]);
  });
});

describe('load failure', () => {
  it('logs a static context, alerts, and falls through to the empty state', async () => {
    const failure = new Error('boom');
    mockGetDocs.mockRejectedValueOnce(failure);
    const tree = await render();
    expect(logger.error).toHaveBeenCalledWith(
      'Error loading sponsorship data',
      failure,
    );
    expect(alertSpy()).toHaveBeenCalledWith(
      'Error',
      'Failed to load sponsorship data. Please try again.',
    );
    expect(has(tree.root, 'my-sponsorships-empty')).toBe(true);
  });

  it('shows none of the lists when a later read fails after an earlier one returned data', async () => {
    resetState({
      asSponsor: [
        sponsorshipDoc('sp1', {
          groupId: 'g1',
          sponsorId: ME,
          sponseeId: 'u2',
          sponseeName: 'Sponsee One',
          startDate: START,
        }),
      ],
    });
    mockGetDocs
      .mockImplementationOnce(() =>
        Promise.resolve({docs: mockState.asSponsor}),
      )
      .mockImplementationOnce(() => Promise.reject(new Error('second')));
    const tree = await render();
    expect(texts(tree.root)).not.toContain('Sponsee One');
    expect(has(tree.root, 'my-sponsorships-empty')).toBe(true);
    expect(lastAlert()[0]).toBe('Error');
  });
});

describe('pull to refresh', () => {
  it('sets refreshing, re-runs all four reads and shows the new data', async () => {
    const tree = await render();
    expect(refreshingProp(tree.root)).toBe(false);
    expect(mockGetDocs).toHaveBeenCalledTimes(4);

    const pending = deferred<{docs: unknown[]}>();
    mockGetDocs.mockReturnValueOnce(pending.promise);
    mockState.requestsFromMe = [
      requestDoc('r9', 'g9', {sponseeId: ME, sponsorId: 'u3'}),
    ];
    await pullToRefresh(tree.root);
    expect(refreshingProp(tree.root)).toBe(true);

    await act(async () => {
      pending.resolve({docs: []});
      await flush();
    });
    expect(mockGetDocs).toHaveBeenCalledTimes(8);
    expect(refreshingProp(tree.root)).toBe(false);
    expect(texts(tree.root)).toContain('My Pending Requests');
  });

  it('clears refreshing when the refresh fails', async () => {
    const tree = await render();
    mockGetDocs.mockRejectedValueOnce(new Error('offline'));
    await pullToRefresh(tree.root);
    expect(refreshingProp(tree.root)).toBe(false);
    expect(lastAlert()).toEqual([
      'Error',
      'Failed to load sponsorship data. Please try again.',
    ]);
  });
});

describe('empty state', () => {
  it('explains how to find or become a sponsor when every list is empty', async () => {
    const tree = await render();
    expect(has(tree.root, 'my-sponsorships-empty')).toBe(true);
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining([
        'No Sponsorships Yet',
        "You don't have any active sponsorships or pending requests.",
        'To find a sponsor, visit a group and check the Sponsors section.\nTo become a sponsor, enable "Available to sponsor" in your Profile settings.',
      ]),
    );
    expect(iconNames(tree.root)).toContain('account-heart-outline');
  });

  it.each([
    [
      'asSponsor',
      sponsorshipDoc('sp1', {groupId: 'g1', sponsorId: ME, sponseeId: 'u2'}),
    ],
    [
      'asSponsee',
      sponsorshipDoc('sp2', {groupId: 'g1', sponsorId: 'u2', sponseeId: ME}),
    ],
    ['requestsToMe', requestDoc('r1', 'g1', {sponseeId: 'u2'})],
    ['requestsFromMe', requestDoc('r2', 'g1', {sponseeId: ME})],
  ])('is hidden when only %s has an entry', async (list, entry) => {
    resetState({[list]: [entry]});
    const tree = await render();
    expect(has(tree.root, 'my-sponsorships-empty')).toBe(false);
    expect(texts(tree.root)).not.toContain('No Sponsorships Yet');
  });
});

describe('availability footer', () => {
  it('says available with a green check when sponsorSettings.isAvailable', async () => {
    resetState({userData: {sponsorSettings: {isAvailable: true}}});
    const tree = await render();
    const icon = tree.root.findAll(
      n => n.type === 'Icon' && n.props.name === 'check-circle',
    )[0];
    expect(icon.props.color).toBe('#4CAF50');
    expect(icon.props.size).toBe(20);
    expect(texts(tree.root)).toContain('You are available to sponsor others');
    expect(texts(tree.root)).toContain('Change this in your Profile settings');
  });

  it.each([
    ['isAvailable false', {sponsorSettings: {isAvailable: false}}],
    ['no sponsorSettings', {}],
    ['no user data', null],
  ])('says not available with a grey outline for %s', async (_l, userData) => {
    resetState({userData});
    const tree = await render();
    const icon = tree.root.findAll(
      n => n.type === 'Icon' && n.props.name === 'circle-outline',
    )[0];
    expect(icon.props.color).toBe('#9E9E9E');
    expect(texts(tree.root)).toContain(
      'You are not currently available to sponsor',
    );
    expect(texts(tree.root)).toContain('Change this in your Profile settings');
  });

  it('shows alongside the lists, not only on the empty state', async () => {
    resetState({requestsFromMe: [requestDoc('r2', 'g1', {sponseeId: ME})]});
    const tree = await render();
    expect(texts(tree.root)).toContain(
      'You are not currently available to sponsor',
    );
  });
});

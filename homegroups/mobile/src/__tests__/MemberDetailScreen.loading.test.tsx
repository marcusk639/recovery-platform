import {
  GroupModel,
  alertSpy,
  fetchGroupMembers,
  fetchServicePositionsForGroup,
  has,
  logger,
  mockDispatch,
  params,
  render,
  rerender,
  resetState,
  selectMemberById,
  selectMemberServicePositionsForGroup,
  selectSponsorSettings,
  setUp,
  texts,
} from './memberDetailHarness';

// Characterization tests: pin the loading view, what the screen fetches on
// mount, the admin lookup and the store-error alert.
setUp();

const LOADING = 'Loading member details...';

describe('MemberDetailScreen — loading view', () => {
  it('shows the spinner while members are loading, even with a member', async () => {
    resetState({membersStatus: 'loading'});
    const root = (await render()).root;
    expect(texts(root)).toEqual([LOADING]);
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(1);
    expect(has(root, 'member-detail-screen')).toBe(false);
  });

  it('shows the spinner when the member is not in the store', async () => {
    resetState({member: undefined});
    const root = (await render()).root;
    expect(texts(root)).toEqual([LOADING]);
    expect(has(root, 'member-detail-screen')).toBe(false);
  });

  it.each(['idle', 'succeeded', 'failed'])(
    'renders the screen when status is %s and the member exists',
    async status => {
      resetState({membersStatus: status});
      const root = (await render()).root;
      expect(has(root, 'member-detail-screen')).toBe(true);
      expect(texts(root)).not.toContain(LOADING);
    },
  );
});

describe('MemberDetailScreen — data loading on mount', () => {
  it('reads the member, positions and sponsor settings by the route ids', async () => {
    await render();
    expect((selectMemberById as jest.Mock).mock.calls[0].slice(1)).toEqual([
      'm-other',
    ]);
    expect(
      (selectMemberServicePositionsForGroup as jest.Mock).mock.calls[0].slice(
        1,
      ),
    ).toEqual(['g1', 'm-other']);
    expect((selectSponsorSettings as jest.Mock).mock.calls[0].slice(1)).toEqual(
      ['m-other'],
    );
  });

  it('fetches nothing when the member and positions are present', async () => {
    await render();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('fetches the group members when the member is missing', async () => {
    resetState({member: undefined});
    await render();
    expect(fetchGroupMembers).toHaveBeenCalledWith('g1');
    expect(mockDispatch.mock.calls).toEqual([
      [{type: 'members/fetch', id: 'g1'}],
    ]);
  });

  it('fetches service positions only when the selector gives undefined', async () => {
    resetState({servicePositions: undefined});
    await render();
    expect(fetchServicePositionsForGroup).toHaveBeenCalledWith('g1');
    expect(mockDispatch.mock.calls).toEqual([
      [{type: 'positions/fetch', id: 'g1'}],
    ]);
  });

  it('fetches members before positions when both are missing', async () => {
    resetState({member: undefined, servicePositions: undefined});
    await render();
    expect(mockDispatch.mock.calls.map(c => c[0].type)).toEqual([
      'members/fetch',
      'positions/fetch',
    ]);
  });

  it('asks whether the signed-in user is a group admin', async () => {
    await render();
    expect((GroupModel.isGroupAdmin as jest.Mock).mock.calls).toEqual([
      ['g1', 'uid-me'],
    ]);
  });

  it('skips the admin lookup when nobody is signed in', async () => {
    resetState({currentUser: null});
    await render();
    expect(GroupModel.isGroupAdmin).not.toHaveBeenCalled();
  });

  it('logs and stays non-admin when the admin lookup fails', async () => {
    const err = new Error('boom');
    (GroupModel.isGroupAdmin as jest.Mock).mockRejectedValue(err);
    const root = (await render()).root;
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error loading member details', err],
    ]);
    expect(texts(root)).not.toContain('Admin Actions');
    expect(texts(root)).toContain('Report User');
  });

  it('does not reload when re-rendered with the same ids', async () => {
    resetState({member: undefined});
    const tree = await render();
    await rerender(tree);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(GroupModel.isGroupAdmin).toHaveBeenCalledTimes(1);
  });

  it('reloads when the member id changes', async () => {
    const tree = await render();
    await rerender(tree, {...params, memberId: 'm-next'});
    expect((GroupModel.isGroupAdmin as jest.Mock).mock.calls).toEqual([
      ['g1', 'uid-me'],
      ['g1', 'uid-me'],
    ]);
  });

  it('reloads when the group id changes', async () => {
    resetState({member: undefined});
    const tree = await render();
    await rerender(tree, {...params, groupId: 'g2'});
    expect(mockDispatch.mock.calls).toEqual([
      [{type: 'members/fetch', id: 'g1'}],
      [{type: 'members/fetch', id: 'g2'}],
    ]);
  });
});

describe('MemberDetailScreen — store error', () => {
  it('alerts the members error', async () => {
    resetState({membersError: 'Could not load'});
    await render();
    expect(alertSpy().mock.calls).toEqual([['Error', 'Could not load']]);
  });

  it.each([null, ''])('does not alert for error %p', async error => {
    resetState({membersError: error});
    await render();
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it('alerts again only when the error changes', async () => {
    resetState({membersError: 'first'});
    const tree = await render();
    await rerender(tree);
    resetState({membersError: 'second'});
    await rerender(tree);
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'first'],
      ['Error', 'second'],
    ]);
  });
});

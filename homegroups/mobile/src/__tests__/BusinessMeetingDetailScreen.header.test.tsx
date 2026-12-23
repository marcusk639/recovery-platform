import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native';
import {
  MEMBER_GROUP,
  act,
  alertMock,
  fails,
  fetchBusinessMeetingById,
  has,
  hangs,
  icons,
  logs,
  meeting,
  mockAuth,
  mockResults,
  mockSelectorCalls,
  mockState,
  openURL,
  pressText,
  render,
  renderTree,
  rerender,
  resetState,
  setUp,
  texts,
} from './businessMeetingDetailHarness';

// Characterization tests: pin loading, the header, roles and who counts as an
// admin before the screen is split.
setUp();

const fetchCalls = () => (fetchBusinessMeetingById as jest.Mock).mock.calls;

describe('BusinessMeetingDetailScreen — loading', () => {
  it('shows only a large blue spinner until the meeting is in the store', async () => {
    resetState({meeting: undefined});
    const root = await render();
    const spinner = root.findByType(ActivityIndicator);
    expect(spinner.props).toMatchObject({size: 'large', color: '#2196F3'});
    expect(root.findAllByType(ScrollView)).toHaveLength(0);
    expect(texts(root)).toEqual([]);
  });

  it('fetches the meeting by id once on mount', async () => {
    await render();
    expect(fetchCalls()).toEqual([['bm1']]);
  });

  it('reads the meeting, agenda, group and members for the route ids', async () => {
    await render();
    expect(mockSelectorCalls).toEqual(
      expect.arrayContaining([
        ['meeting', 'bm1'],
        ['agenda', 'bm1'],
        ['status'],
        ['group', 'g1'],
        ['members', 'g1'],
      ]),
    );
  });

  it('shows the refresh spinner while the fetch is pending', async () => {
    mockResults['bm/fetchById'] = hangs;
    const root = await render();
    expect(root.findByType(RefreshControl).props.refreshing).toBe(true);
  });

  it('clears the refresh spinner when the fetch settles', async () => {
    const root = await render();
    expect(root.findByType(RefreshControl).props.refreshing).toBe(false);
  });

  it('refetches on pull to refresh', async () => {
    const root = await render();
    await act(async () => {
      root.findByType(RefreshControl).props.onRefresh();
      await new Promise(resolve => setImmediate(resolve));
    });
    expect(fetchCalls()).toEqual([['bm1'], ['bm1']]);
  });

  it('alerts when the fetch fails', async () => {
    mockResults['bm/fetchById'] = fails(new Error('boom'));
    await render();
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to load business meeting. Please try again later.',
    );
  });

  it('stays silent when the fetch was skipped by its condition', async () => {
    mockResults['bm/fetchById'] = fails({name: 'ConditionError'});
    await render();
    expect(alertMock()).not.toHaveBeenCalled();
  });

  it('stays silent when the fetch rejects with nothing', async () => {
    mockResults['bm/fetchById'] = fails(undefined);
    await render();
    expect(alertMock()).not.toHaveBeenCalled();
  });

  it('logs nothing when the fetch fails', async () => {
    mockResults['bm/fetchById'] = fails(new Error('boom'));
    await render();
    Object.values(logs).forEach(spy => expect(spy).not.toHaveBeenCalled());
  });

  it('tags the screen with the meeting id', async () => {
    expect(has(await render(), 'business-meeting-detail-screen-bm1')).toBe(
      true,
    );
  });
});

describe('BusinessMeetingDetailScreen — header', () => {
  const badgeColor = (root: Awaited<ReturnType<typeof render>>) =>
    StyleSheet.flatten(root.findAllByType(Text)[0].parent!.props.style)
      .backgroundColor;

  it.each([
    ['scheduled', 'Scheduled', '#2196F3'],
    ['in_progress', 'In Progress', '#FF9800'],
    ['completed', 'Completed', '#4CAF50'],
    ['cancelled', 'Cancelled', '#F44336'],
    ['postponed', 'postponed', '#9E9E9E'],
  ])('labels status %s as %s in %s', async (status, label, color) => {
    resetState({meeting: meeting({status})});
    const root = await render();
    expect(texts(root)[0]).toBe(label);
    expect(badgeColor(root)).toBe(color);
  });

  it('shows the long date and a 12-hour time range', async () => {
    const t = texts(await render());
    expect(t).toContain('Wednesday, March 4, 2026');
    expect(t).toContain('7:05 PM - 8:30 PM');
  });

  it('shows only the start time without an end time', async () => {
    resetState({meeting: meeting({startTime: '00:00', endTime: undefined})});
    expect(texts(await render())).toContain('12:00 AM');
  });

  it('shows noon as 12 PM', async () => {
    resetState({meeting: meeting({startTime: '12:00', endTime: '9:07'})});
    expect(texts(await render())).toContain('12:00 PM - 9:07 AM');
  });

  it('shows an in-person location with a map marker and no join button', async () => {
    const root = await render();
    expect(texts(root)).toContain('Church basement');
    expect(texts(root)).not.toContain('Join');
    expect(icons(root).map(i => i.name)).toContain('map-marker');
  });

  it('shows an online meeting with a join button that opens the link', async () => {
    resetState({
      meeting: meeting({isOnline: true, onlineLink: 'https://zoom.us/j/1'}),
    });
    const root = await render();
    expect(texts(root)).toContain('Online Meeting');
    expect(texts(root)).not.toContain('Church basement');
    expect(icons(root).map(i => i.name)).toContain('video');
    await pressText(root, 'Join');
    expect(openURL()).toHaveBeenCalledWith('https://zoom.us/j/1');
  });

  it('shows no join button for an online meeting without a link', async () => {
    resetState({meeting: meeting({isOnline: true})});
    const root = await render();
    expect(texts(root)).toContain('Online Meeting');
    expect(texts(root)).not.toContain('Join');
  });

  it('renders the header icons in order', async () => {
    const names = icons(await render()).map(i => i.name);
    expect(names.slice(0, 5)).toEqual([
      'pencil',
      'delete',
      'calendar',
      'clock-outline',
      'map-marker',
    ]);
  });
});

describe('BusinessMeetingDetailScreen — roles', () => {
  it('names the chair and secretary from the members list', async () => {
    const t = texts(await render());
    expect(t).toEqual(
      expect.arrayContaining([
        'Meeting Roles',
        'Chair',
        'Chair Person',
        'Secretary',
        'Secretary Person',
      ]),
    );
  });

  it('matches a role holder by member id when the uid is missing', async () => {
    resetState({meeting: meeting({chair: 'm3', secretary: 'nobody'})});
    const t = texts(await render());
    expect(t).toContain('No Uid');
    expect(t).toContain('Unknown');
  });

  it('shows Unknown for a member without a name', async () => {
    resetState({members: [{id: 'm1', userId: 'u-chair'}]});
    const t = texts(await render());
    expect(t.filter(x => x === 'Unknown')).toHaveLength(2);
  });
});

describe('BusinessMeetingDetailScreen — admin status', () => {
  const ADMIN_ONLY_TEXT = ['Manage Agenda', 'Meeting Actions'];

  it('shows an admin the edit and delete buttons and admin controls', async () => {
    const root = await render();
    const names = icons(root).map(i => i.name);
    expect(names.slice(0, 2)).toEqual(['pencil', 'delete']);
    ADMIN_ONLY_TEXT.forEach(t => expect(texts(root)).toContain(t));
  });

  it('hides every admin control from a member', async () => {
    resetState({group: MEMBER_GROUP});
    const root = await render();
    expect(icons(root).map(i => i.name)).not.toContain('delete');
    ADMIN_ONLY_TEXT.forEach(t => expect(texts(root)).not.toContain(t));
  });

  it('treats a group without admins as having none', async () => {
    resetState({group: {id: 'g1'}});
    expect(texts(await render())).not.toContain('Meeting Actions');
  });

  it('treats a signed-out user as a non-admin', async () => {
    mockAuth.currentUser = null;
    expect(texts(await render())).not.toContain('Meeting Actions');
  });

  it('decides admin status on mount, not when the group arrives later', async () => {
    resetState({group: undefined});
    const tree = await renderTree();
    mockState.group = {id: 'g1', admins: ['user1']};
    await rerender(tree);
    expect(texts(tree.root)).not.toContain('Meeting Actions');
  });

  it('keeps admin status when the group is later removed', async () => {
    const tree = await renderTree();
    mockState.group = MEMBER_GROUP;
    await rerender(tree);
    expect(texts(tree.root)).toContain('Meeting Actions');
  });
});

import {RefreshControl} from 'react-native';
import {
  MEMBER_GROUP,
  act,
  alertMock,
  announcement,
  byTestID,
  deleteAnnouncement,
  fails,
  fetchAnnouncementsForGroup,
  flush,
  mockNavigate,
  mockResults,
  pressID,
  render,
  resetState,
  setUp,
  texts,
} from './groupAnnouncementsHarness';

// Characterization tests: pin the announcement cards (badges, read counts,
// delete) and the fetch / refresh error handling before the screen is split.
setUp();

const card = async (fields: Record<string, unknown>) => {
  resetState({announcements: [announcement(fields)]});
  return render();
};

describe('GroupAnnouncementsScreen — announcement cards', () => {
  it('shows the title, content and author line', async () => {
    const root = await card({});
    const createdAt = new Date(2026, 0, 15, 10, 30).toLocaleDateString(
      'en-US',
      {year: 'numeric', month: 'short', day: 'numeric'},
    );
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Business meeting',
        'We meet after the regular meeting.',
        `Posted by Sam on ${createdAt}`,
      ]),
    );
  });

  it('clamps the content to three lines', async () => {
    const root = await card({});
    const content = root.find(
      n =>
        n.props.children === 'We meet after the regular meeting.' &&
        n.props.numberOfLines !== undefined,
    );
    expect(content.props.numberOfLines).toBe(3);
  });

  it('marks a pinned announcement', async () => {
    expect(texts(await card({isPinned: true}))).toContain('📌 Pinned');
  });

  it('shows no badges on a plain published announcement', async () => {
    const shown = texts(await card({}));
    expect(shown).not.toContain('📌 Pinned');
    expect(shown.some(t => t.startsWith('🕐'))).toBe(false);
  });

  it('shows the date a scheduled announcement goes out', async () => {
    const scheduledFor = new Date(2026, 5, 1, 9, 0);
    const root = await card({status: 'scheduled', scheduledFor});
    expect(texts(root)).toContain(`🕐 ${scheduledFor.toLocaleDateString()}`);
  });

  it('shows Pending for a scheduled announcement without a date', async () => {
    const root = await card({status: 'scheduled'});
    expect(texts(root)).toContain('🕐 Pending');
  });

  it('renders one card per announcement in store order', async () => {
    resetState({
      announcements: [
        announcement({id: 'a2', title: 'Second'}),
        announcement({id: 'a1', title: 'First'}),
      ],
    });
    const root = await render();
    const ids = root
      .findAll(
        n =>
          typeof n.type !== 'string' &&
          /^announcement-card-/.test(n.props.testID ?? ''),
      )
      .map(n => n.props.testID);
    expect(ids).toEqual(['announcement-card-a2', 'announcement-card-a1']);
  });

  it('does not open announcement details from a card', async () => {
    const root = await card({});
    const pressables = byTestID(root, 'announcement-card-a1')[0].findAll(
      n => typeof n.props.onPress === 'function',
    );
    pressables.forEach(n =>
      expect(n.props.testID ?? n.parent?.props.testID).toMatch(
        /^announcement-delete-button-a1$/,
      ),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('GroupAnnouncementsScreen — delete', () => {
  it('deletes straight away, without a confirmation', async () => {
    const root = await card({});
    await pressID(root, 'announcement-delete-button-a1');
    expect(deleteAnnouncement).toHaveBeenCalledWith({
      groupId: 'g1',
      announcementId: 'a1',
    });
    expect(alertMock()).not.toHaveBeenCalled();
  });

  it('alerts when the delete fails', async () => {
    const root = await card({});
    mockResults['announcements/delete'] = fails(new Error('denied'));
    await pressID(root, 'announcement-delete-button-a1');
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to delete announcement. Please try again.',
    );
  });

  it('gives a member no delete button', async () => {
    resetState({group: MEMBER_GROUP, announcements: [announcement()]});
    const root = await render();
    expect(byTestID(root, 'announcement-delete-button-a1')).toHaveLength(0);
  });
});

describe('GroupAnnouncementsScreen — fetching', () => {
  const loadFailure = [
    'Error',
    'Failed to load announcements. Please try again later.',
  ];

  it('alerts when the fetch fails', async () => {
    resetState({group: MEMBER_GROUP});
    mockResults['announcements/fetch'] = fails(new Error('offline'));
    await render();
    expect(alertMock()).toHaveBeenCalledWith(...loadFailure);
  });

  it('stays quiet when the fetch was skipped because data is cached', async () => {
    resetState({group: MEMBER_GROUP});
    mockResults['announcements/fetch'] = fails({name: 'ConditionError'});
    await render();
    expect(alertMock()).not.toHaveBeenCalled();
  });

  it('stays quiet when the fetch rejects with nothing', async () => {
    resetState({group: MEMBER_GROUP});
    mockResults['announcements/fetch'] = fails(undefined);
    await render();
    expect(alertMock()).not.toHaveBeenCalled();
  });

  it('fetches again on pull to refresh', async () => {
    resetState({group: MEMBER_GROUP});
    const root = await render();
    (fetchAnnouncementsForGroup as jest.Mock).mockClear();
    await act(async () => {
      root.findByType(RefreshControl).props.onRefresh();
    });
    await flush();
    expect(fetchAnnouncementsForGroup).toHaveBeenCalledWith({
      groupId: 'g1',
      isAdmin: false,
    });
    expect(root.findByType(RefreshControl).props.refreshing).toBe(false);
  });
});

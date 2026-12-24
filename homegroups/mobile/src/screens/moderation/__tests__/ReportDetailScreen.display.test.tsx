/**
 * ReportDetailScreen characterization: what the loaded report shows (status
 * banner, details, people, content, review info) and the profile link.
 */
import {
  setUp,
  render,
  mockState,
  mockNavigate,
  mockRouteParams,
  fakeReport,
  REPORTED_NAME,
  REPORTER_NAME,
  REVIEWED_AT,
  hasText,
  texts,
  textNode,
  hosts,
  iconNames,
  pressText,
  styleOf,
} from '../../../__tests__/reportDetailHarness';

setUp();

const renderWith = async (fields: Record<string, unknown>) => {
  mockState.report = fakeReport(fields);
  return render();
};

/** The nearest host View above a node. */
const hostView = (node: any) => {
  let n = node.parent;
  while (n && n.type !== 'View') {
    n = n.parent;
  }
  return n;
};

/** The banner is the first View under the ScrollView. */
const banner = (root: any) =>
  hosts(root, 'RCTScrollView')[0].findAll(
    (n: any) => n.type === 'View' && n.props.style,
  )[0];

describe('status banner', () => {
  it.each([
    ['pending', 'Pending', 'clock-outline', '#FF9800'],
    ['reviewed', 'Reviewed', 'eye', '#2196F3'],
    ['actioned', 'Actioned', 'check-circle', '#4CAF50'],
    ['dismissed', 'Dismissed', 'close-circle', '#9E9E9E'],
    ['escalated', 'Escalated', 'eye', '#757575'],
  ])('%s → "%s", icon %s, colour %s', async (status, label, icon, colour) => {
    const tree = await renderWith({status});
    expect(iconNames(tree.root)[0]).toBe(icon);
    const bannerIcon = hosts(tree.root, 'Icon')[0];
    expect(bannerIcon.props.size).toBe(24);
    expect(bannerIcon.props.color).toBe(colour);
    const labelNode = textNode(tree.root, label);
    expect(styleOf(labelNode).color).toBe(colour);
    expect(styleOf(banner(tree.root)).backgroundColor).toBe(`${colour}15`);
  });

  it.each([
    ['content_removed', 'Action: content removed'],
    ['user_banned', 'Action: user banned'],
    ['warning', 'Action: warning'],
    ['none', 'Action: none'],
  ])('shows action %s as "%s"', async (action, shown) => {
    const tree = await renderWith({status: 'actioned', action});
    expect(hasText(tree.root, shown)).toBe(true);
  });

  it('shows no action line without an action', async () => {
    const tree = await renderWith({status: 'actioned', action: undefined});
    expect(texts(tree.root).some(t => t.startsWith('Action:'))).toBe(false);
  });

  it('shows no action line for an empty action', async () => {
    const tree = await renderWith({status: 'actioned', action: ''});
    expect(texts(tree.root).some(t => t.startsWith('Action:'))).toBe(false);
  });
});

describe('report details', () => {
  it.each([
    ['message', 'Chat Message'],
    ['announcement', 'Announcement'],
    ['user', 'User Profile'],
    ['photo', 'Content'],
  ])('content type %s shows as "%s"', async (contentType, label) => {
    const tree = await renderWith({contentType});
    expect(hasText(tree.root, 'Type')).toBe(true);
    expect(hasText(tree.root, label)).toBe(true);
  });

  it.each([
    ['harassment', 'Harassment or bullying'],
    ['spam', 'Spam or promotional content'],
    ['inappropriate', 'Inappropriate content'],
    ['threatening', 'Threatening behavior'],
    ['other', 'Other'],
    ['made_up_reason', 'made_up_reason'],
  ])('reason %s shows as "%s"', async (reason, label) => {
    const tree = await renderWith({reason});
    expect(hasText(tree.root, 'Reason')).toBe(true);
    expect(hasText(tree.root, label)).toBe(true);
  });

  it('shows the reason badge icon', async () => {
    const tree = await render();
    const icon = hosts(tree.root, 'Icon').find(
      n => n.props.name === 'alert-circle',
    );
    expect(icon?.props.size).toBe(16);
    expect(icon?.props.color).toBe('#FF9800');
  });

  it('shows when it was reported, absolute and relative', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Reported')).toBe(true);
    expect(hasText(tree.root, 'Jan 15, 2026 2:30 PM')).toBe(true);
    expect(hasText(tree.root, 'Time ago')).toBe(true);
    expect(hasText(tree.root, '2 days ago')).toBe(true);
  });
});

describe('people', () => {
  it('shows the reported user with an upper-case initial', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Reported User')).toBe(true);
    expect(hasText(tree.root, REPORTED_NAME)).toBe(true);
    expect(hasText(tree.root, 'Z')).toBe(true);
    expect(hasText(tree.root, 'View Profile →')).toBe(true);
  });

  it('shows the reporter with an upper-case initial and a green avatar', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Reported By')).toBe(true);
    expect(hasText(tree.root, REPORTER_NAME)).toBe(true);
    const initial = textNode(tree.root, 'Q');
    expect(styleOf(hostView(initial)).backgroundColor).toBe('#4CAF50');
    expect(styleOf(hostView(textNode(tree.root, 'Z'))).backgroundColor).toBe(
      '#F44336',
    );
  });

  it('"View Profile" opens the reported member in the route group', async () => {
    mockRouteParams.groupId = 'g-route';
    const tree = await renderWith({groupId: 'g-doc'});
    await pressText(tree.root, 'View Profile →');
    expect(mockNavigate).toHaveBeenCalledWith('GroupMemberDetails', {
      groupId: 'g-route',
      memberId: 'reported-uid',
    });
  });

  it('copes with empty names', async () => {
    const tree = await renderWith({reportedUserName: '', reporterName: ''});
    expect(hasText(tree.root, 'Reported User')).toBe(true);
  });
});

describe('reported content and notes', () => {
  it('quotes the content snapshot', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Reported Content')).toBe(true);
    expect(hasText(tree.root, '"fake snapshot text"')).toBe(true);
  });

  it.each([undefined, ''])(
    'hides the content section for snapshot %p',
    async contentSnapshot => {
      const tree = await renderWith({contentSnapshot});
      expect(hasText(tree.root, 'Reported Content')).toBe(false);
    },
  );

  it("shows the reporter's notes", async () => {
    const tree = await render();
    expect(hasText(tree.root, "Reporter's Notes")).toBe(true);
    expect(hasText(tree.root, 'fake reporter notes')).toBe(true);
  });

  it.each([undefined, ''])(
    "hides the reporter's notes for description %p",
    async description => {
      const tree = await renderWith({description});
      expect(hasText(tree.root, "Reporter's Notes")).toBe(false);
    },
  );
});

describe('review information', () => {
  const reviewed = {
    status: 'actioned',
    reviewedBy: 'admin-uid',
    reviewedByName: 'fake-admin',
    reviewedAt: REVIEWED_AT,
    adminNotes: 'fake admin notes',
  };

  it('shows reviewer, time and notes once reviewed', async () => {
    const tree = await renderWith(reviewed);
    expect(hasText(tree.root, 'Review Information')).toBe(true);
    expect(hasText(tree.root, 'Reviewed by')).toBe(true);
    expect(hasText(tree.root, 'fake-admin')).toBe(true);
    expect(hasText(tree.root, 'Reviewed at')).toBe(true);
    expect(hasText(tree.root, 'Jan 16, 2026 9:05 AM')).toBe(true);
    expect(hasText(tree.root, 'Admin Notes:')).toBe(true);
    expect(hasText(tree.root, 'fake admin notes')).toBe(true);
  });

  it('falls back to "Admin" without a reviewer name', async () => {
    const tree = await renderWith({...reviewed, reviewedByName: undefined});
    expect(hasText(tree.root, 'Admin')).toBe(true);
  });

  it('omits the notes block without admin notes', async () => {
    const tree = await renderWith({...reviewed, adminNotes: undefined});
    expect(hasText(tree.root, 'Review Information')).toBe(true);
    expect(hasText(tree.root, 'Admin Notes:')).toBe(false);
  });

  it.each([
    ['reviewedBy', {reviewedBy: undefined}],
    ['reviewedAt', {reviewedAt: undefined}],
  ])('is hidden without %s', async (_field, missing) => {
    const tree = await renderWith({...reviewed, ...missing});
    expect(hasText(tree.root, 'Review Information')).toBe(false);
    expect(hasText(tree.root, 'Admin Notes:')).toBe(false);
  });

  it('shows review info on a still-pending report too', async () => {
    const tree = await renderWith({...reviewed, status: 'pending'});
    expect(hasText(tree.root, 'Review Information')).toBe(true);
    expect(hasText(tree.root, 'Admin Notes')).toBe(true);
  });
});

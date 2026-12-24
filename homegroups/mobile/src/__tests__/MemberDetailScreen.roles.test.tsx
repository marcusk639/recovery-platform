import {
  act,
  asAdmin,
  fakeMember,
  mockChildProps,
  pressText,
  render,
  resetState,
  setUp,
  texts,
} from './memberDetailHarness';

// Characterization tests: pin what each viewer sees (self vs other, admin vs
// not, signed out) and the report modal wiring.
setUp();

const ACTIONS = [
  'Message',
  'Report User',
  'Admin Actions',
  'Make Admin',
  'Remove Admin Status',
  'Remove from Group',
];
const visibleActions = (t: string[]) => t.filter(s => ACTIONS.includes(s));

describe('MemberDetailScreen — what each viewer sees', () => {
  it('non-admin viewing another member: Message and Report User', async () => {
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual(['Message', 'Report User']);
  });

  it('admin viewing a non-admin member: Message plus Make Admin, Remove, Report', async () => {
    asAdmin();
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual([
      'Message',
      'Admin Actions',
      'Make Admin',
      'Remove from Group',
      'Report User',
    ]);
  });

  it('admin viewing an admin member: Remove Admin Status instead of Make Admin', async () => {
    asAdmin({member: fakeMember({isAdmin: true})});
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual([
      'Message',
      'Admin Actions',
      'Remove Admin Status',
      'Remove from Group',
      'Report User',
    ]);
  });

  it('non-admin viewing their own profile: no actions', async () => {
    resetState({currentUser: {uid: 'm-other'}});
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual([]);
  });

  it('admin viewing their own profile: no actions', async () => {
    asAdmin({currentUser: {uid: 'm-other'}});
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual([]);
  });

  it('decides "own profile" by the route memberId, not member.userId', async () => {
    resetState({
      currentUser: {uid: 'uid-other'},
      member: fakeMember({userId: 'uid-other'}),
    });
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual(['Message', 'Report User']);
  });

  it('signed out: Message and Report User, no admin lookup', async () => {
    asAdmin({currentUser: null});
    const t = texts((await render()).root);
    expect(visibleActions(t)).toEqual(['Message', 'Report User']);
  });

  it('shows a flag icon on each Report User button', async () => {
    asAdmin();
    const root = (await render()).root;
    expect(root.findAll(n => n.props.name === 'flag')).toHaveLength(1);
  });
});

describe('MemberDetailScreen — report modal', () => {
  it('mounts the modal hidden with the reported member', async () => {
    await render();
    expect(mockChildProps.ReportContentModal).toEqual({
      visible: false,
      onClose: expect.any(Function),
      contentType: 'user',
      reportedUserId: 'm-other',
      reportedUserName: 'test member',
      groupId: 'g1',
    });
  });

  it('mounts the modal on the own profile too', async () => {
    resetState({currentUser: {uid: 'm-other'}});
    await render();
    expect(mockChildProps.ReportContentModal.visible).toBe(false);
  });

  it('does not mount the modal while loading', async () => {
    resetState({membersStatus: 'loading'});
    await render();
    expect(mockChildProps.ReportContentModal).toBeUndefined();
  });

  it('opens from Report User and closes from onClose', async () => {
    const root = (await render()).root;
    await pressText(root, 'Report User');
    expect(mockChildProps.ReportContentModal.visible).toBe(true);
    await act(async () => mockChildProps.ReportContentModal.onClose());
    expect(mockChildProps.ReportContentModal.visible).toBe(false);
  });

  it("opens from the admin section's Report User", async () => {
    asAdmin();
    const root = (await render()).root;
    await pressText(root, 'Report User');
    expect(mockChildProps.ReportContentModal.visible).toBe(true);
  });
});

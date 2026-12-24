import {
  GroupModel,
  act,
  alertSpy,
  asAdmin,
  fakeMember,
  flush,
  logger,
  mockDispatch,
  mockNavigation,
  pressAlertButton,
  pressText,
  pressableOf,
  render,
  setUp,
  textNode,
  texts,
} from './memberDetailHarness';

// Characterization tests: pin each admin action's call, its alerts, the
// members refresh, the busy state, and the remove-member confirmation.
setUp();

const model = (name: keyof typeof GroupModel) =>
  GroupModel[name] as unknown as jest.Mock;
const refresh = [{type: 'members/fetch', id: 'g1'}];

/** Records model calls, alerts, dispatches and goBack in one ordered log. */
function trackOrder() {
  const log: string[] = [];
  ['makeAdmin', 'removeAdmin', 'removeMember'].forEach(name =>
    model(name as keyof typeof GroupModel).mockImplementation(async () => {
      log.push(name);
    }),
  );
  alertSpy().mockImplementation((title: string) => log.push(`alert:${title}`));
  mockDispatch.mockImplementation(action => {
    log.push(`dispatch:${action.type}`);
    return {unwrap: () => Promise.resolve()};
  });
  mockNavigation.goBack.mockImplementation(() => log.push('goBack'));
  return log;
}

describe.each([
  [
    'Make Admin',
    'makeAdmin',
    false,
    'test member is now an admin of this group',
    'Error making member admin',
    'Failed to make member an admin',
  ],
  [
    'Remove Admin Status',
    'removeAdmin',
    true,
    'test member is no longer an admin of this group',
    'Error removing admin status',
    'Failed to remove admin status',
  ],
] as const)(
  'MemberDetailScreen — %s',
  (button, call, memberIsAdmin, success, logText, failure) => {
    beforeEach(() => asAdmin({member: fakeMember({isAdmin: memberIsAdmin})}));

    it('calls the model, alerts success, then refreshes members', async () => {
      const log = trackOrder();
      await pressText((await render()).root, button);
      expect(model(call).mock.calls).toEqual([['g1', 'm-other']]);
      expect(alertSpy().mock.calls).toEqual([['Success', success]]);
      expect(mockDispatch.mock.calls).toEqual([refresh]);
      expect(log).toEqual([call, 'alert:Success', 'dispatch:members/fetch']);
      expect(mockNavigation.goBack).not.toHaveBeenCalled();
    });

    it('logs, alerts and skips the refresh when the model fails', async () => {
      const err = new Error('denied');
      model(call).mockRejectedValue(err);
      const root = (await render()).root;
      await pressText(root, button);
      expect((logger.error as jest.Mock).mock.calls).toEqual([[logText, err]]);
      expect(alertSpy().mock.calls).toEqual([['Error', failure]]);
      expect(mockDispatch).not.toHaveBeenCalled();
      expect(texts(root)).toContain(button);
    });

    it('alerts success then the error when the refresh fails', async () => {
      const err = new Error('refresh');
      mockDispatch.mockReturnValue({unwrap: () => Promise.reject(err)});
      await pressText((await render()).root, button);
      expect(alertSpy().mock.calls).toEqual([
        ['Success', success],
        ['Error', failure],
      ]);
      expect((logger.error as jest.Mock).mock.calls).toEqual([[logText, err]]);
    });

    it('disables every action while running, then re-enables them', async () => {
      let resolve!: () => void;
      model(call).mockReturnValue(new Promise<void>(r => (resolve = r)));
      const root = (await render()).root;
      let pending!: Promise<void>;
      await act(async () => {
        pending = pressableOf(textNode(root, button)).props.onPress();
        await flush();
      });
      expect(visibleButtons(texts(root))).toEqual([]);
      expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(3);
      await act(async () => {
        resolve();
        await pending;
        await flush();
      });
      expect(visibleButtons(texts(root))).toEqual([
        'Message',
        button,
        'Remove from Group',
      ]);
    });
  },
);

const visibleButtons = (t: string[]) =>
  t.filter(s =>
    [
      'Message',
      'Make Admin',
      'Remove Admin Status',
      'Remove from Group',
    ].includes(s),
  );

describe('MemberDetailScreen — Remove from Group', () => {
  beforeEach(() => asAdmin());

  it('asks for confirmation before doing anything', async () => {
    await pressText((await render()).root, 'Remove from Group');
    expect(alertSpy().mock.calls).toEqual([
      [
        'Remove Member',
        'Are you sure you want to remove test member from this group?',
        [
          {text: 'Cancel', style: 'cancel'},
          {text: 'Remove', style: 'destructive', onPress: expect.any(Function)},
        ],
      ],
    ]);
    expect(model('removeMember')).not.toHaveBeenCalled();
  });

  it('does nothing on Cancel', async () => {
    await pressText((await render()).root, 'Remove from Group');
    await pressAlertButton('Cancel');
    expect(model('removeMember')).not.toHaveBeenCalled();
    expect(alertSpy()).toHaveBeenCalledTimes(1);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it('removes, alerts success, refreshes and goes back on Remove', async () => {
    const root = (await render()).root;
    await pressText(root, 'Remove from Group');
    const log = trackOrder();
    await pressAlertButton('Remove');
    expect(model('removeMember').mock.calls).toEqual([['g1', 'm-other']]);
    expect(alertSpy().mock.calls.slice(1)).toEqual([
      ['Success', 'test member has been removed from the group'],
    ]);
    expect(mockDispatch.mock.calls).toEqual([refresh]);
    expect(log).toEqual([
      'removeMember',
      'alert:Success',
      'dispatch:members/fetch',
      'goBack',
    ]);
    // The busy state is never cleared on success: the screen is leaving.
    expect(visibleButtons(texts(root))).toEqual([]);
  });

  it('logs, alerts and stays when removal fails', async () => {
    const err = new Error('denied');
    model('removeMember').mockRejectedValue(err);
    const root = (await render()).root;
    await pressText(root, 'Remove from Group');
    await pressAlertButton('Remove');
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error removing member', err],
    ]);
    expect(alertSpy().mock.calls.slice(1)).toEqual([
      ['Error', 'Failed to remove member from the group'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    expect(visibleButtons(texts(root))).toEqual([
      'Message',
      'Make Admin',
      'Remove from Group',
    ]);
  });

  it('alerts success then the error, and stays, when the refresh fails', async () => {
    const err = new Error('refresh');
    mockDispatch.mockReturnValue({unwrap: () => Promise.reject(err)});
    await pressText((await render()).root, 'Remove from Group');
    await pressAlertButton('Remove');
    expect(alertSpy().mock.calls.slice(1)).toEqual([
      ['Success', 'test member has been removed from the group'],
      ['Error', 'Failed to remove member from the group'],
    ]);
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it('disables every action while removing', async () => {
    model('removeMember').mockReturnValue(new Promise(() => {}));
    const root = (await render()).root;
    await pressText(root, 'Remove from Group');
    await act(async () => {
      const calls = alertSpy().mock.calls;
      calls[0][2][1].onPress();
      await flush();
    });
    expect(visibleButtons(texts(root))).toEqual([]);
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(3);
  });
});

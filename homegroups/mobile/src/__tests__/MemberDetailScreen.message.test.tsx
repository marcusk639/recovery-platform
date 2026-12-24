import {
  DirectMessageModel,
  act,
  alertSpy,
  asAdmin,
  fakeMember,
  flush,
  generateThreadId,
  logger,
  mockNavigation,
  pressText,
  pressableOf,
  render,
  resetState,
  setUp,
  textNode,
  texts,
} from './memberDetailHarness';

// Characterization tests: pin the Message button's consent check, the
// DirectMessage navigation params, the busy state and every failure alert.
setUp();

const checkCanMessage = () => DirectMessageModel.checkCanMessage as jest.Mock;

describe('MemberDetailScreen — Message', () => {
  it('checks consent by the member userId and opens the thread', async () => {
    resetState({member: fakeMember({photoUrl: 'https://example.test/p.png'})});
    await pressText((await render()).root, 'Message');
    expect(checkCanMessage().mock.calls).toEqual([['uid-me', 'uid-other']]);
    expect((generateThreadId as jest.Mock).mock.calls).toEqual([
      ['uid-me', 'uid-other'],
    ]);
    expect(mockNavigation.navigate.mock.calls).toEqual([
      [
        'DirectMessage',
        {
          threadId: 'thread:uid-me:uid-other',
          otherUserId: 'uid-other',
          otherUserName: 'test member',
          otherUserPhotoURL: 'https://example.test/p.png',
        },
      ],
    ]);
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it.each([undefined, null, ''])(
    'passes an undefined photo for photoUrl %p',
    async photoUrl => {
      resetState({member: fakeMember({photoUrl})});
      await pressText((await render()).root, 'Message');
      const [, navParams] = mockNavigation.navigate.mock.calls[0];
      expect(navParams).toHaveProperty('otherUserPhotoURL', undefined);
    },
  );

  it.each([undefined, ''])(
    'alerts and does nothing else without a userId (%p)',
    async userId => {
      resetState({member: fakeMember({userId})});
      await pressText((await render()).root, 'Message');
      expect(alertSpy().mock.calls).toEqual([
        ['Error', 'Unable to message this user.'],
      ]);
      expect(checkCanMessage()).not.toHaveBeenCalled();
      expect(mockNavigation.navigate).not.toHaveBeenCalled();
    },
  );

  it('does nothing when signed out', async () => {
    resetState({currentUser: null});
    await pressText((await render()).root, 'Message');
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(checkCanMessage()).not.toHaveBeenCalled();
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('alerts the refusal reason when messaging is not allowed', async () => {
    checkCanMessage().mockResolvedValue({
      canMessage: false,
      reason: 'This member has turned off messages',
    });
    const root = (await render()).root;
    await pressText(root, 'Message');
    expect(alertSpy().mock.calls).toEqual([
      ['Cannot Message', 'This member has turned off messages'],
    ]);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    expect(texts(root)).toContain('Message');
  });

  it.each([undefined, ''])(
    'uses the default refusal text for reason %p',
    async reason => {
      checkCanMessage().mockResolvedValue({canMessage: false, reason});
      await pressText((await render()).root, 'Message');
      expect(alertSpy().mock.calls).toEqual([
        ['Cannot Message', 'Unable to message this user'],
      ]);
    },
  );

  it('logs and alerts when the consent check throws', async () => {
    const err = new Error('offline');
    checkCanMessage().mockRejectedValue(err);
    const root = (await render()).root;
    await pressText(root, 'Message');
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error starting direct message', err],
    ]);
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Failed to start conversation. Please try again.'],
    ]);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    expect(texts(root)).toContain('Message');
  });

  it('shows the busy state on every action while checking, then clears it', async () => {
    let resolve!: (v: unknown) => void;
    checkCanMessage().mockReturnValue(new Promise(r => (resolve = r)));
    asAdmin();
    const root = (await render()).root;
    let pending!: Promise<void>;
    await act(async () => {
      pending = pressableOf(textNode(root, 'Message')).props.onPress();
      await flush();
    });
    const t = texts(root);
    expect(t).not.toContain('Message');
    expect(t).not.toContain('Make Admin');
    expect(t).not.toContain('Remove from Group');
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(3);
    await act(async () => {
      resolve({canMessage: true});
      await pending;
      await flush();
    });
    expect(texts(root)).toContain('Message');
    expect(texts(root)).toContain('Make Admin');
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
  });
});

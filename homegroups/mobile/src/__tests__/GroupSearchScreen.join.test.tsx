import {
  act,
  alertSpy,
  callChild,
  dispatched,
  group,
  mockChildProps,
  mockDispatch,
  mockNavigate,
  mockState,
  ok,
  pressAlertButton,
  pressText,
  render,
  resetState,
  setUp,
  textNode,
  texts,
} from './groupSearchHarness';
import type {ReactTestInstance} from 'react-test-renderer';

// Characterization tests: pin joining (signed in and via the auth modal),
// the success and error alerts, and View Details navigation.
setUp();

const OVERVIEW = [
  'Home',
  {
    screen: 'GroupOverview',
    params: {groupId: 'g1', groupName: 'Sunrise Group'},
  },
];
const JOINED = [
  {type: 'groups/join', id: 'g1'},
  {type: 'auth/fetchUserData', uid: 'user1'},
];

const actions = () =>
  dispatched().filter(
    a => a.type === 'groups/join' || a.type.startsWith('auth'),
  );

const joinButtonOf = (root: ReactTestInstance, name: string) => {
  let header = textNode(root, name).parent;
  while (header && header.type !== 'View') {
    header = header.parent;
  }
  return header!.findAll(
    n => typeof n.type !== 'string' && n.props.style?.minWidth === 80,
  )[0];
};

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

describe('GroupSearchScreen — join while signed in', () => {
  beforeEach(() => resetState({nearbyGroups: [group()]}));

  it('joins, refreshes the user, then offers to view the group', async () => {
    const root = (await render()).root;
    await pressText(root, 'Join');
    expect(actions()).toEqual(JOINED);
    const [title, message, buttons] = alertSpy().mock.calls[0];
    expect([title, message]).toEqual([
      'Success',
      "You've joined Sunrise Group!",
    ]);
    expect(
      buttons.map((b: {text: string; style?: string}) => [b.text, b.style]),
    ).toEqual([
      ['View Group', undefined],
      ['Stay Here', 'cancel'],
    ]);
    expect(mockNavigate).not.toHaveBeenCalled();
    await pressAlertButton(0, 'View Group');
    expect(mockNavigate.mock.calls).toEqual([OVERVIEW]);
  });

  it('disables only that Join button and shows a spinner meanwhile', async () => {
    resetState({
      nearbyGroups: [group(), group({id: 'g2', name: 'Group Two'})],
    });
    const pending = deferred();
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/join' ? {unwrap: () => pending.promise} : ok,
    );
    const root = (await render()).root;
    act(() => {
      joinButtonOf(root, 'Sunrise Group').props.onPress();
    });
    const busy = joinButtonOf(root, 'Sunrise Group');
    expect(busy.props.disabled).toBe(true);
    expect(
      busy
        .findAll(n => n.type === 'ActivityIndicator')
        .map(s => [s.props.size, s.props.color]),
    ).toEqual([['small', '#FFFFFF']]);
    expect(texts(busy)).toEqual([]);
    expect(joinButtonOf(root, 'Group Two').props.disabled).toBe(false);

    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    await act(async () => {});
    const idle = joinButtonOf(root, 'Sunrise Group');
    expect(idle.props.disabled).toBe(false);
    expect(texts(idle)).toEqual(['Join']);
  });

  it.each([
    [{message: 'Group is full'}, 'Group is full'],
    [{message: ''}, 'Failed to join group. Please try again.'],
    [{}, 'Failed to join group. Please try again.'],
  ])('alerts the failure %j as "%s"', async (error, shown) => {
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/join'
        ? {unwrap: () => Promise.reject(error)}
        : ok,
    );
    const root = (await render()).root;
    await pressText(root, 'Join');
    expect(actions()).toEqual([JOINED[0]]);
    expect(alertSpy().mock.calls).toEqual([['Error', shown]]);
    expect(joinButtonOf(root, 'Sunrise Group').props.disabled).toBe(false);
  });

  it('alerts when refreshing the user fails after joining', async () => {
    mockDispatch.mockImplementation(action =>
      action.type === 'auth/fetchUserData'
        ? {unwrap: () => Promise.reject({message: 'offline'})}
        : ok,
    );
    const root = (await render()).root;
    await pressText(root, 'Join');
    expect(actions()).toEqual(JOINED);
    expect(alertSpy().mock.calls).toEqual([['Error', 'offline']]);
  });

  it('does nothing for a group without an id', async () => {
    resetState({nearbyGroups: [group({id: ''})]});
    const root = (await render()).root;
    await pressText(root, 'Join');
    expect(actions()).toEqual([]);
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(mockChildProps.AuthModal.visible).toBe(false);
  });

  it('View Details opens the group overview in the Home tab', async () => {
    const root = (await render()).root;
    await pressText(root, 'View Details');
    expect(mockNavigate.mock.calls).toEqual([OVERVIEW]);
    expect(actions()).toEqual([]);
  });
});

describe('GroupSearchScreen — join while signed out', () => {
  beforeEach(() => resetState({currentUser: null, nearbyGroups: [group()]}));

  it('starts with the auth modal closed and a generic subtitle', async () => {
    await render();
    expect(mockChildProps.AuthModal).toMatchObject({
      visible: false,
      title: 'Create Account to Join',
      subtitle: 'Sign up to join this group',
    });
  });

  it('asks the user to sign up for that group', async () => {
    const root = (await render()).root;
    await pressText(root, 'Join');
    expect(actions()).toEqual([]);
    expect(mockChildProps.AuthModal).toMatchObject({
      visible: true,
      subtitle: 'Sign up to join Sunrise Group',
    });
  });

  it('finishes the join after a successful sign-up', async () => {
    const root = (await render()).root;
    await pressText(root, 'Join');
    mockState.currentUser = {uid: 'user1'};
    await callChild('AuthModal', 'onAuthSuccess');
    expect(mockChildProps.AuthModal).toMatchObject({
      visible: false,
      subtitle: 'Sign up to join this group',
    });
    expect(actions()).toEqual(JOINED);
    expect(alertSpy().mock.calls[0][0]).toBe('Success');
  });

  it('drops the join silently if the user is still signed out', async () => {
    const root = (await render()).root;
    await pressText(root, 'Join');
    await callChild('AuthModal', 'onAuthSuccess');
    expect(mockChildProps.AuthModal.visible).toBe(false);
    expect(actions()).toEqual([]);
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it('forgets the group when the modal is closed', async () => {
    const root = (await render()).root;
    await pressText(root, 'Join');
    await callChild('AuthModal', 'onClose');
    expect(mockChildProps.AuthModal).toMatchObject({
      visible: false,
      subtitle: 'Sign up to join this group',
    });
    mockState.currentUser = {uid: 'user1'};
    await callChild('AuthModal', 'onAuthSuccess');
    expect(actions()).toEqual([]);
  });

  it('still lets a signed-out user view details', async () => {
    const root = (await render()).root;
    await pressText(root, 'View Details');
    expect(mockNavigate.mock.calls).toEqual([OVERVIEW]);
  });
});

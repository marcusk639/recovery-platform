/**
 * TreasurerHandoffScreen: what it reads on mount, how members are built from
 * those reads, and how load and listener failures surface.
 */
import React from 'react';
import renderer from 'react-test-renderer';
import {
  act,
  alertCalls,
  failNext,
  fetchGroupById,
  getOpLog,
  logger,
  mockDispatch,
  mockRouteParams,
  mockSelectorArgs,
  mockState,
  render,
  seedDoc,
  seedMember,
  setCurrentUser,
  setUp,
  spinners,
  texts,
  TreasurerHandoffScreen,
} from '../../../__tests__/treasurerHandoffHarness';

setUp();

const memberNames = (tree: renderer.ReactTestRenderer) =>
  texts(tree.root).filter(t =>
    ['Alpha', 'Beta', 'Fake Alpha', 'Fake Beta', 'Unknown Member'].includes(t),
  );

describe('loading state', () => {
  it('shows a large spinner and Loading... before the member read resolves', async () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<TreasurerHandoffScreen />);
    });
    expect(texts(tree.root)).toEqual(['Loading...']);
    expect(spinners(tree.root)).toEqual([
      expect.objectContaining({size: 'large', color: '#2196F3'}),
    ]);
    await act(async () => {
      await new Promise(resolve => setImmediate(resolve));
    });
    expect(texts(tree.root)).not.toContain('Loading...');
    act(() => tree.unmount());
  });
});

describe('reads on mount', () => {
  it('queries members of the route group, listens to the group, then reads each other member', async () => {
    await render();

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'members',
        constraints: [['where', 'groupId', '==', 'g1']],
      },
      {op: 'listen', path: 'groups/g1'},
      {op: 'get', path: 'users/u2'},
      {op: 'get', path: 'users/u3'},
    ]);
  });

  it('uses the route groupId for the query, the listener and the store lookup', async () => {
    mockRouteParams.groupId = 'g-other';
    seedDoc('members/x1', {groupId: 'g-other', userId: 'u7'});

    await render();

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'members',
        constraints: [['where', 'groupId', '==', 'g-other']],
      },
      {op: 'listen', path: 'groups/g-other'},
      {op: 'get', path: 'users/u7'},
    ]);
    expect(mockSelectorArgs[0]).toEqual([{}, 'g-other']);
  });

  it('does not fetch the group when the store already has it', async () => {
    await render();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(fetchGroupById).not.toHaveBeenCalled();
  });

  it('dispatches fetchGroupById(groupId) when the group is not in the store', async () => {
    mockState.group = undefined;
    mockRouteParams.groupId = 'g-missing';

    await render();

    expect(fetchGroupById).toHaveBeenCalledTimes(1);
    expect(fetchGroupById).toHaveBeenCalledWith('g-missing');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'groups/fetchById',
      id: 'g-missing',
    });
  });
});

describe('member list built from the reads', () => {
  it('lists every other member by their users displayName, in query order, with role when set', async () => {
    const tree = await render();

    expect(memberNames(tree)).toEqual(['Alpha', 'Beta']);
    expect(texts(tree.root)).toContain('GSR');
    expect(texts(tree.root)).not.toContain('Fake Me');
  });

  it('falls back to the member name, then to Unknown Member', async () => {
    seedDoc('users/u2', {});
    seedDoc('users/u3', {displayName: ''});
    seedMember('m4', {userId: 'u4'});

    const tree = await render();

    expect(memberNames(tree)).toEqual([
      'Fake Alpha',
      'Fake Beta',
      'Unknown Member',
    ]);
  });

  it('skips member docs without a userId and never reads a users doc for them', async () => {
    seedDoc('members/m5', {groupId: 'g1', name: 'Fake Ghost'});
    seedDoc('members/m6', {groupId: 'g1', userId: '', name: 'Fake Blank'});

    const tree = await render();

    expect(texts(tree.root)).not.toContain('Fake Ghost');
    expect(texts(tree.root)).not.toContain('Fake Blank');
    expect(getOpLog().filter(e => e.op === 'get')).toEqual([
      {op: 'get', path: 'users/u2'},
      {op: 'get', path: 'users/u3'},
    ]);
  });

  it('ignores members of other groups', async () => {
    seedDoc('members/z1', {groupId: 'g2', userId: 'u9', name: 'Fake Else'});
    const tree = await render();
    expect(texts(tree.root)).not.toContain('Fake Else');
  });

  it('includes the signed-in member too when nobody is signed in', async () => {
    setCurrentUser(null);
    mockState.group = {id: 'g1', treasurers: ['']};

    const tree = await render();

    expect(texts(tree.root)).toContain('Fake Me');
  });
});

describe('load failures', () => {
  it('alerts and shows no members when the members query fails', async () => {
    const error = new Error('fake query failure');
    failNext('getDocs', error, 'members');

    const tree = await render();

    expect(alertCalls()).toEqual([['Error', 'Failed to load member data.']]);
    expect(logger.error).toHaveBeenCalledWith('Error loading data', error);
    expect(texts(tree.root)).toContain('No other members in this group.');
    expect(texts(tree.root)).not.toContain('Loading...');
  });

  it('drops the whole list when one users read fails', async () => {
    failNext('get', new Error('fake read failure'), 'users/u3');

    const tree = await render();

    expect(alertCalls()).toEqual([['Error', 'Failed to load member data.']]);
    expect(memberNames(tree)).toEqual([]);
  });

  it('logs a listener error without alerting and keeps the selection view', async () => {
    const error = new Error('fake listen failure');
    failNext('listen', error, 'groups/g1');

    const tree = await render();

    expect(logger.error).toHaveBeenCalledWith(
      'Error subscribing to handoff changes',
      error,
    );
    expect(alertCalls()).toEqual([]);
    expect(texts(tree.root)).toContain('Transfer Treasurer Role');
  });

  it('treats a group document without pendingTreasurerHandoff as no pending handoff', async () => {
    seedDoc('groups/g1', {});
    const tree = await render();
    expect(texts(tree.root)).toContain('Transfer Treasurer Role');
  });
});

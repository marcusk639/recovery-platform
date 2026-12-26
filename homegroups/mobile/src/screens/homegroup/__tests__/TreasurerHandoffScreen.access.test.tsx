/**
 * TreasurerHandoffScreen: which view each signed-in member gets (role gating),
 * and the not-a-treasurer view's own behaviour.
 */
import renderer from 'react-test-renderer';
import {
  handoff,
  icons,
  mockGoBack,
  mockNavigate,
  mockState,
  pressText,
  render,
  seedDoc,
  setCurrentUser,
  setUp,
  texts,
} from '../../../__tests__/treasurerHandoffHarness';

setUp();

const SELECT = 'Transfer Treasurer Role';
const RECIPIENT = 'Treasurer Role Transfer';
const WAITING = 'Transfer Pending';
const NO_ACCESS = 'Not a Treasurer';
const VIEWS = [SELECT, RECIPIENT, WAITING, NO_ACCESS];

const viewOf = (tree: renderer.ReactTestRenderer) =>
  texts(tree.root).filter(t => VIEWS.includes(t));

const pending = (fields: Record<string, unknown>) =>
  seedDoc('groups/g1', {pendingTreasurerHandoff: handoff(fields)});

describe('without a pending handoff', () => {
  it('a treasurer gets the selection view', async () => {
    expect(viewOf(await render())).toEqual([SELECT]);
  });

  it('a member not listed in treasurers gets the not-a-treasurer view', async () => {
    mockState.group = {id: 'g1', treasurers: ['someone-else']};
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });

  it('a group without a treasurers field gets the not-a-treasurer view', async () => {
    mockState.group = {id: 'g1'};
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });

  it('a group not in the store yet gets the not-a-treasurer view', async () => {
    mockState.group = undefined;
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });

  it('an admin who is not a treasurer gets the not-a-treasurer view', async () => {
    mockState.group = {id: 'g1', admins: ['user1'], treasurers: []};
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });

  it('a co-treasurer among several gets the selection view', async () => {
    mockState.group = {id: 'g1', treasurers: ['u2', 'user1']};
    expect(viewOf(await render())).toEqual([SELECT]);
  });

  it('nobody signed in gets the not-a-treasurer view', async () => {
    setCurrentUser(null);
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });
});

describe('with a pending handoff', () => {
  it('the recipient gets the recipient view even when not a treasurer', async () => {
    mockState.group = {id: 'g1', treasurers: ['fake-from']};
    pending({toUserId: 'user1'});
    expect(viewOf(await render())).toEqual([RECIPIENT]);
  });

  it('the initiator gets the waiting view', async () => {
    pending({fromUserId: 'user1'});
    expect(viewOf(await render())).toEqual([WAITING]);
  });

  it('the initiator gets the waiting view even when no longer a treasurer', async () => {
    mockState.group = {id: 'g1', treasurers: []};
    pending({fromUserId: 'user1'});
    expect(viewOf(await render())).toEqual([WAITING]);
  });

  it('the recipient view wins when one member is both sides', async () => {
    pending({fromUserId: 'user1', toUserId: 'user1'});
    expect(viewOf(await render())).toEqual([RECIPIENT]);
  });

  it('another treasurer, neither side, still gets the selection view', async () => {
    pending({});
    expect(viewOf(await render())).toEqual([SELECT]);
  });

  it('a non-treasurer, neither side, gets the not-a-treasurer view', async () => {
    mockState.group = {id: 'g1', treasurers: ['fake-from']};
    pending({});
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });

  it('nobody signed in, with ids on both sides, gets the not-a-treasurer view', async () => {
    setCurrentUser(null);
    pending({});
    expect(viewOf(await render())).toEqual([NO_ACCESS]);
  });

  it('a null pendingTreasurerHandoff counts as none', async () => {
    seedDoc('groups/g1', {pendingTreasurerHandoff: null});
    expect(viewOf(await render())).toEqual([SELECT]);
  });
});

describe('not-a-treasurer view', () => {
  beforeEach(() => {
    mockState.group = {id: 'g1', treasurers: []};
  });

  it('explains who may transfer, with a lock icon and a Go Back button', async () => {
    const tree = await render();

    expect(texts(tree.root)).toEqual([
      'Not a Treasurer',
      'Only current treasurers can initiate a role transfer.',
      'Go Back',
    ]);
    expect(icons(tree.root)).toEqual([
      expect.objectContaining({name: 'account-lock', size: 64}),
    ]);
  });

  it('Go Back pops the screen and navigates nowhere else', async () => {
    const tree = await render();

    await pressText(tree, 'Go Back');

    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockGoBack).toHaveBeenCalledWith();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows no member list or search', async () => {
    const tree = await render();
    expect(
      tree.root.findAll(n => n.props.placeholder === 'Search members...'),
    ).toHaveLength(0);
    expect(texts(tree.root)).not.toContain('Alpha');
  });
});

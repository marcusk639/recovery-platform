/**
 * HandoffConfirmationScreen: completing the handoff (confirm alert, the
 * completeHandoff thunk, in-flight state, success and error alerts, and the
 * return to the treasury for a claimed group).
 */
import {
  alertSpy,
  AsyncStorage,
  cancelHandoff,
  completeHandoff,
  deferred,
  lastAlert,
  mockDispatch,
  mockGoBack,
  mockNavigate,
  mockPopTo,
  mockRouteParams,
  mockState,
  mockUnwrap,
  press,
  pressAlert,
  pressText,
  render,
  settle,
  setUp,
  spinners,
  startAlert,
  styleOf,
  textNode,
  texts,
} from '../../../__tests__/handoffConfirmationHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>['root'];

const completeButton = (root: Root) => {
  const [node] = root.findAll(
    n =>
      typeof n.props.onPress === 'function' &&
      typeof n.type !== 'string' &&
      n.findAll(c => c.props.name === 'check-all' || c.props.color === '#FFFFFF')
        .length > 0,
  );
  return node;
};

const confirm = async (root: Root) => {
  await pressText(root, 'Complete Handoff');
  await pressAlert('Complete Transfer');
};

describe('confirm alert', () => {
  it('asks before transferring, naming the new treasurer and the current balance', async () => {
    mockState.stats.g1 = {groupId: 'g1', balance: 321.5};
    const tree = await render();
    await pressText(tree.root, 'Complete Handoff');

    expect(alertSpy()).toHaveBeenCalledTimes(1);
    const {title, message, buttons} = lastAlert();
    expect(title).toBe('Complete Handoff');
    expect(message).toBe(
      'This will transfer the treasurer role to Bailey Sample.\n\nCurrent Balance: $321.50\n\nThis action cannot be undone.',
    );
    expect(buttons.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Complete Transfer', 'destructive'],
    ]);
    expect(buttons[0].onPress).toBeUndefined();
    expect(completeHandoff).not.toHaveBeenCalled();
  });

  it('states a $0.00 balance when the stats are not loaded', async () => {
    mockState.stats = {};
    const tree = await render();
    await pressText(tree.root, 'Complete Handoff');

    expect(lastAlert().message).toContain('Current Balance: $0.00\n\n');
  });

  it('does nothing more when the alert is cancelled', async () => {
    const tree = await render();
    await pressText(tree.root, 'Complete Handoff');
    mockDispatch.mockClear();

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(texts(tree.root)).toContain('Complete Handoff');
  });
});

describe('completing', () => {
  it('dispatches completeHandoff with the route group and handoff ids', async () => {
    mockRouteParams.groupId = 'g9';
    mockRouteParams.handoffId = 'h9';
    mockState.handoffs.h9 = mockState.handoffs.h1;
    const tree = await render();
    mockDispatch.mockClear();
    await confirm(tree.root);

    expect(completeHandoff).toHaveBeenCalledTimes(1);
    expect(completeHandoff).toHaveBeenCalledWith({
      groupId: 'g9',
      handoffId: 'h9',
    });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0][0]).toEqual({
      type: 'handoff/complete',
      arg: {groupId: 'g9', handoffId: 'h9'},
    });
    expect(cancelHandoff).not.toHaveBeenCalled();
  });

  it('shows a white spinner and disables both buttons while completing', async () => {
    const pending = deferred();
    mockUnwrap['handoff/complete'] = () => pending.promise;
    const tree = await render();
    await pressText(tree.root, 'Complete Handoff');
    await startAlert('Complete Transfer');

    const [spinner] = spinners(tree.root);
    expect(spinners(tree.root)).toHaveLength(1);
    expect(spinner.props.color).toBe('#FFFFFF');
    expect(spinner.props.size).toBeUndefined();
    expect(texts(tree.root)).not.toContain('Complete Handoff');
    const button = completeButton(tree.root);
    expect(button.props.disabled).toBe(true);
    expect(styleOf(button).backgroundColor).toBe('#BDBDBD');
    await expect(press(spinner)).rejects.toThrow('disabled');
    await expect(pressText(tree.root, 'Cancel')).rejects.toThrow('disabled');

    pending.resolve(undefined);
    await settle();
    expect(spinners(tree.root)).toHaveLength(0);
    expect(texts(tree.root)).toContain('Complete Handoff');
    expect(completeButton(tree.root).props.disabled).toBe(false);
    expect(styleOf(completeButton(tree.root)).backgroundColor).toBe('#4CAF50');
  });

  it('announces success, naming the new treasurer and the route group name', async () => {
    mockRouteParams.groupName = 'Fake Tuesday Group';
    const tree = await render();
    await confirm(tree.root);

    const {title, message, buttons} = lastAlert();
    expect(title).toBe('Handoff Complete!');
    expect(message).toBe(
      'Bailey Sample is now the treasurer for Fake Tuesday Group.',
    );
    expect(buttons.map(b => b.text)).toEqual(['OK']);
    expect(mockPopTo).not.toHaveBeenCalled();
  });

  it('OK returns to the treasury for a claimed group without reading storage', async () => {
    const getItem = jest.spyOn(AsyncStorage, 'getItem');
    const tree = await render();
    await confirm(tree.root);
    await pressAlert('OK');

    expect(mockPopTo).toHaveBeenCalledTimes(1);
    expect(mockPopTo).toHaveBeenCalledWith('GroupTreasury', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
    expect(getItem).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('reads the group of the route group id for the claimed check', async () => {
    mockRouteParams.groupId = 'g2';
    mockState.groups = {
      g1: {id: 'g1', isClaimed: false},
      g2: {id: 'g2', isClaimed: true},
    };
    const tree = await render();
    await confirm(tree.root);
    await pressAlert('OK');

    expect(mockPopTo).toHaveBeenCalledWith('GroupTreasury', {
      groupId: 'g2',
      groupName: 'Test Group',
    });
  });
});

describe('completion errors', () => {
  it('shows the error message and stays on the screen', async () => {
    mockUnwrap['handoff/complete'] = () =>
      Promise.reject(new Error('Network down'));
    const tree = await render();
    await confirm(tree.root);

    expect(lastAlert().title).toBe('Error');
    expect(lastAlert().message).toBe('Network down');
    expect(alertSpy().mock.calls.map(c => c[0])).not.toContain(
      'Handoff Complete!',
    );
    expect(mockPopTo).not.toHaveBeenCalled();
    expect(completeButton(tree.root).props.disabled).toBe(false);
    expect(textNode(tree.root, 'Complete Handoff')).toBeDefined();
  });

  it('falls back to a generic message for an error without one', async () => {
    mockUnwrap['handoff/complete'] = () => Promise.reject({});
    const tree = await render();
    await confirm(tree.root);

    expect(lastAlert().message).toBe('Failed to complete handoff');
  });

  it("shows the generic message for the slice's string rejection (pre-existing)", async () => {
    mockUnwrap['handoff/complete'] = () =>
      Promise.reject('Cannot complete a handoff with status: pending.');
    const tree = await render();
    await confirm(tree.root);

    expect(lastAlert().message).toBe('Failed to complete handoff');
  });

  it('lets the treasurer try again after an error', async () => {
    mockUnwrap['handoff/complete'] = () => Promise.reject(new Error('x'));
    const tree = await render();
    await confirm(tree.root);
    delete mockUnwrap['handoff/complete'];
    await confirm(tree.root);

    expect(completeHandoff).toHaveBeenCalledTimes(2);
    expect(lastAlert().title).toBe('Handoff Complete!');
  });
});

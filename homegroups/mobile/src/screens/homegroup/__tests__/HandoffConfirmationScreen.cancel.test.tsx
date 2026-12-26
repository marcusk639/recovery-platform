/**
 * HandoffConfirmationScreen: cancelling the handoff (confirm alert, the
 * cancelHandoff thunk, in-flight state, success and error alerts).
 */
import {
  alertSpy,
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

const confirmCancel = async (root: Root) => {
  await pressText(root, 'Cancel');
  await pressAlert('Yes, Cancel');
};

it('asks before cancelling', async () => {
  const tree = await render();
  await pressText(tree.root, 'Cancel');

  expect(alertSpy()).toHaveBeenCalledTimes(1);
  const {title, message, buttons} = lastAlert();
  expect(title).toBe('Cancel Handoff');
  expect(message).toBe(
    'Are you sure you want to cancel this handoff? You will remain the treasurer.',
  );
  expect(buttons.map(b => [b.text, b.style])).toEqual([
    ['No', 'cancel'],
    ['Yes, Cancel', 'destructive'],
  ]);
  expect(buttons[0].onPress).toBeUndefined();
  expect(cancelHandoff).not.toHaveBeenCalled();
});

it('dispatches cancelHandoff with the route group and handoff ids', async () => {
  mockRouteParams.groupId = 'g7';
  mockRouteParams.handoffId = 'h7';
  mockState.handoffs.h7 = mockState.handoffs.h1;
  const tree = await render();
  mockDispatch.mockClear();
  await confirmCancel(tree.root);

  expect(cancelHandoff).toHaveBeenCalledTimes(1);
  expect(cancelHandoff).toHaveBeenCalledWith({groupId: 'g7', handoffId: 'h7'});
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch.mock.calls[0][0]).toEqual({
    type: 'handoff/cancel',
    arg: {groupId: 'g7', handoffId: 'h7'},
  });
  expect(completeHandoff).not.toHaveBeenCalled();
});

it('shows a small red spinner and disables both buttons while cancelling', async () => {
  const pending = deferred();
  mockUnwrap['handoff/cancel'] = () => pending.promise;
  const tree = await render();
  await pressText(tree.root, 'Cancel');
  await startAlert('Yes, Cancel');

  expect(spinners(tree.root)).toHaveLength(1);
  const [spinner] = spinners(tree.root);
  expect(spinner.props.color).toBe('#F44336');
  expect(spinner.props.size).toBe('small');
  expect(texts(tree.root)).not.toContain('Cancel');
  await expect(press(spinner)).rejects.toThrow('disabled');
  await expect(pressText(tree.root, 'Complete Handoff')).rejects.toThrow(
    'disabled',
  );
  // Only completing greys out the Complete button.
  const completeTouchable = textNode(tree.root, 'Complete Handoff');
  let node = completeTouchable.parent;
  while (node && node.props.disabled === undefined) {
    node = node.parent;
  }
  expect(styleOf(node!).backgroundColor).toBe('#4CAF50');

  pending.resolve(undefined);
  await settle();
  expect(spinners(tree.root)).toHaveLength(0);
  expect(texts(tree.root)).toContain('Cancel');
});

it('announces the cancellation and goes back on OK', async () => {
  const tree = await render();
  await confirmCancel(tree.root);

  const {title, message, buttons} = lastAlert();
  expect(title).toBe('Handoff Cancelled');
  expect(message).toBe('The handoff has been cancelled.');
  expect(buttons.map(b => b.text)).toEqual(['OK']);
  expect(mockGoBack).not.toHaveBeenCalled();

  await pressAlert('OK');
  expect(mockGoBack).toHaveBeenCalledTimes(1);
  expect(mockPopTo).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});

describe('cancellation errors', () => {
  it('shows the error message and stays on the screen', async () => {
    mockUnwrap['handoff/cancel'] = () => Promise.reject(new Error('Offline'));
    const tree = await render();
    await confirmCancel(tree.root);

    expect(lastAlert().title).toBe('Error');
    expect(lastAlert().message).toBe('Offline');
    expect(alertSpy().mock.calls.map(c => c[0])).not.toContain(
      'Handoff Cancelled',
    );
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(texts(tree.root)).toContain('Cancel');
  });

  it('falls back to a generic message for an error without one', async () => {
    mockUnwrap['handoff/cancel'] = () => Promise.reject({message: ''});
    const tree = await render();
    await confirmCancel(tree.root);

    expect(lastAlert().message).toBe('Failed to cancel handoff');
  });

  it("shows the generic message for the slice's string rejection (pre-existing)", async () => {
    mockUnwrap['handoff/cancel'] = () => Promise.reject('Permission denied');
    const tree = await render();
    await confirmCancel(tree.root);

    expect(lastAlert().message).toBe('Failed to cancel handoff');
  });

  it('lets the treasurer try again after an error', async () => {
    mockUnwrap['handoff/cancel'] = () => Promise.reject(new Error('x'));
    const tree = await render();
    await confirmCancel(tree.root);
    delete mockUnwrap['handoff/cancel'];
    await confirmCancel(tree.root);

    expect(cancelHandoff).toHaveBeenCalledTimes(2);
    expect(lastAlert().title).toBe('Handoff Cancelled');
  });
});

import {
  act,
  addCall,
  alerts,
  dispatched,
  fillAdd,
  flush,
  input,
  item,
  MINUTES,
  mockDispatch,
  pressableOf,
  pressIcon,
  pressText,
  rejecting,
  render,
  setUp,
  textNode,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: failed saves (which message is shown, what the form
// keeps) and the in-flight state of the submit button.
setUp();

describe('ManageAgendaScreen — failures', () => {
  it('shows an Error rejection message and keeps the form', async () => {
    mockDispatch.mockReturnValue(rejecting(new Error('Fake failure')));
    const root = await render();
    await fillAdd(root, {minutes: '9'});
    await pressText(root, 'Add Item');
    expect(alerts()).toEqual([['Error', 'Fake failure']]);
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
    expect(input(root, MINUTES).props.value).toBe('9');
    expect(textNode(root, 'Add Item')).toBeDefined();
  });

  it('falls back when the rejection is a plain string (rejectWithValue)', async () => {
    mockDispatch.mockReturnValue(rejecting('Failed to add agenda item'));
    const root = await render();
    await fillAdd(root);
    await pressText(root, 'Add Item');
    expect(alerts()).toEqual([['Error', 'Failed to save agenda item.']]);
  });

  it('falls back when the Error has an empty message', async () => {
    mockDispatch.mockReturnValue(rejecting(new Error('')));
    withItems([item()]);
    const root = await render();
    await pressIcon(root, 'pencil');
    await pressText(root, 'Save Changes');
    expect(alerts()).toEqual([['Error', 'Failed to save agenda item.']]);
    expect(textNode(root, 'Edit Agenda Item')).toBeDefined();
  });

  it('lets the user retry after a failure', async () => {
    mockDispatch.mockReturnValueOnce(rejecting(new Error('Fake failure')));
    const root = await render();
    await fillAdd(root);
    await pressText(root, 'Add Item');
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({}), addCall({})]);
    expect(alerts().at(-1)).toEqual(['Success', 'Agenda item added.']);
  });
});

describe('ManageAgendaScreen — in flight', () => {
  it('shows a spinner and disables submit until the save settles', async () => {
    let settle!: () => void;
    mockDispatch.mockReturnValue({
      unwrap: () => new Promise<void>(resolve => (settle = resolve)),
    });
    const root = await render();
    await fillAdd(root);
    const submit = pressableOf(textNode(root, 'Add Item'));
    await act(async () => {
      submit.props.onPress();
      await flush();
    });
    expect(textNode(root, 'Add Item')).toBeUndefined();
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(1);
    const busy = root.findAll(
      n => typeof n.props.onPress === 'function' && n.props.disabled === true,
    );
    expect(busy.length).toBeGreaterThan(0);
    await act(async () => {
      settle();
      await flush();
    });
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
    expect(alerts()).toEqual([['Success', 'Agenda item added.']]);
  });

  it('re-enables submit after a failure', async () => {
    mockDispatch.mockReturnValue(rejecting(new Error('Fake failure')));
    const root = await render();
    await fillAdd(root);
    await pressText(root, 'Add Item');
    expect(pressableOf(textNode(root, 'Add Item')).props.disabled).toBe(false);
  });
});

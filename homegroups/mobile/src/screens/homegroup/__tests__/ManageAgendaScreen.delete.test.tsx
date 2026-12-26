import {
  alerts,
  alertSpy,
  dispatched,
  item,
  mockDispatch,
  pressAlertButton,
  pressIcon,
  rejecting,
  removeAgendaItem,
  render,
  setUp,
  textNode,
  threeItems,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: deleting an agenda item through the confirm alert.
setUp();

describe('ManageAgendaScreen — delete', () => {
  it('asks for confirmation naming the item, without dispatching', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'delete', 1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alertSpy.mock.calls[0];
    expect(title).toBe('Delete Item');
    expect(message).toBe('Are you sure you want to delete "Fake Item Two"?');
    expect(
      (buttons as {text: string; style: string}[]).map(b => [b.text, b.style]),
    ).toEqual([
      ['Cancel', 'cancel'],
      ['Delete', 'destructive'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('Cancel has no handler and deletes nothing', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'delete', 0);
    const buttons = alertSpy.mock.calls[0][2] as {onPress?: unknown}[];
    expect(buttons[0].onPress).toBeUndefined();
    await pressAlertButton('Cancel');
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('Delete removes the tapped item from the route meeting', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'delete', 2);
    await pressAlertButton('Delete');
    expect(dispatched()).toEqual([
      {type: 'agenda/remove', arg: {meetingId: 'meeting-1', itemId: 'item-3'}},
    ]);
    expect(removeAgendaItem).toHaveBeenCalledTimes(1);
  });

  it('shows no further alert when the delete succeeds', async () => {
    withItems([item()]);
    await pressIcon(await render(), 'delete');
    await pressAlertButton('Delete');
    expect(alerts()).toHaveLength(1);
  });

  it('alerts a fixed message when the delete is rejected', async () => {
    withItems([item()]);
    mockDispatch.mockReturnValue(rejecting('Fake server reason'));
    await pressIcon(await render(), 'delete');
    await pressAlertButton('Delete');
    expect(alerts().at(-1)).toEqual(['Error', 'Failed to delete agenda item.']);
  });

  it('uses the same message for an Error rejection', async () => {
    withItems([item()]);
    mockDispatch.mockReturnValue(rejecting(new Error('Fake server reason')));
    await pressIcon(await render(), 'delete');
    await pressAlertButton('Delete');
    expect(alerts().at(-1)).toEqual(['Error', 'Failed to delete agenda item.']);
  });

  it('quotes a title with quotes in it verbatim', async () => {
    withItems([item({title: 'Fake "quoted" item'})]);
    await pressIcon(await render(), 'delete');
    expect(alertSpy.mock.calls[0][1]).toBe(
      'Are you sure you want to delete "Fake "quoted" item"?',
    );
  });

  it('does not open the edit form', async () => {
    withItems([item()]);
    const root = await render();
    await pressIcon(root, 'delete');
    await pressAlertButton('Delete');
    expect(textNode(root, 'Edit Agenda Item')).toBeUndefined();
  });
});

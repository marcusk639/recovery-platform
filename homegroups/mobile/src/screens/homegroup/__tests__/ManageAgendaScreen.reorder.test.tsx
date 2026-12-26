import {
  alerts,
  cardTitles,
  dispatched,
  icons,
  item,
  mockDispatch,
  pressableOf,
  pressIcon,
  rejecting,
  render,
  reorderAgendaItems,
  setUp,
  threeItems,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: moving agenda items up and down. The new order is
// computed from the store array's positions and sent for every item.
setUp();

const reorderCall = (itemOrders: {id: string; order: number}[]) => ({
  type: 'agenda/reorder',
  arg: {meetingId: 'meeting-1', itemOrders},
});

const disabledFlags = (
  root: Awaited<ReturnType<typeof render>>,
  name: string,
) => icons(root, name).map(i => Boolean(pressableOf(i).props.disabled));

describe('ManageAgendaScreen — reorder controls', () => {
  it('disables up on the first card and down on the last', async () => {
    withItems(threeItems());
    const root = await render();
    expect(disabledFlags(root, 'chevron-up')).toEqual([true, false, false]);
    expect(disabledFlags(root, 'chevron-down')).toEqual([false, false, true]);
  });

  it('greys out the disabled chevrons only', async () => {
    withItems(threeItems());
    const root = await render();
    expect(icons(root, 'chevron-up').map(i => i.props.color)).toEqual([
      '#BDBDBD',
      '#757575',
      '#757575',
    ]);
    expect(icons(root, 'chevron-down').map(i => i.props.color)).toEqual([
      '#757575',
      '#757575',
      '#BDBDBD',
    ]);
  });

  it('dims the disabled buttons with the disabled style', async () => {
    withItems(threeItems());
    const root = await render();
    const opacity = (name: string) =>
      icons(root, name).map(i =>
        [pressableOf(i).props.style]
          .flat(Infinity)
          .some((s: {opacity?: number} | false) => s && s.opacity === 0.5),
      );
    expect(opacity('chevron-up')).toEqual([true, false, false]);
    expect(opacity('chevron-down')).toEqual([false, false, true]);
  });

  it('disables both directions for a single item', async () => {
    withItems([item()]);
    const root = await render();
    expect(disabledFlags(root, 'chevron-up')).toEqual([true]);
    expect(disabledFlags(root, 'chevron-down')).toEqual([true]);
  });

  it('enables down on the first of two and up on the second', async () => {
    withItems(threeItems().slice(0, 2));
    const root = await render();
    expect(disabledFlags(root, 'chevron-up')).toEqual([true, false]);
    expect(disabledFlags(root, 'chevron-down')).toEqual([false, true]);
  });

  it('ignores a direct press on the first up button', async () => {
    withItems(threeItems());
    const root = await render();
    await pressableOf(icons(root, 'chevron-up')[0]).props.onPress();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('ignores a direct press on the last down button', async () => {
    withItems(threeItems());
    const root = await render();
    await pressableOf(icons(root, 'chevron-down')[2]).props.onPress();
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});

describe('ManageAgendaScreen — reorder payloads', () => {
  it('moving the second item up swaps the first two', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'chevron-up', 1);
    expect(dispatched()).toEqual([
      reorderCall([
        {id: 'item-2', order: 0},
        {id: 'item-1', order: 1},
        {id: 'item-3', order: 2},
      ]),
    ]);
  });

  it('moving the last item up swaps the last two', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'chevron-up', 2);
    expect(dispatched()).toEqual([
      reorderCall([
        {id: 'item-1', order: 0},
        {id: 'item-3', order: 1},
        {id: 'item-2', order: 2},
      ]),
    ]);
  });

  it('moving the first item down swaps the first two', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'chevron-down', 0);
    expect(dispatched()).toEqual([
      reorderCall([
        {id: 'item-2', order: 0},
        {id: 'item-1', order: 1},
        {id: 'item-3', order: 2},
      ]),
    ]);
  });

  it('moving the middle item down swaps the last two', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'chevron-down', 1);
    expect(dispatched()).toEqual([
      reorderCall([
        {id: 'item-1', order: 0},
        {id: 'item-3', order: 1},
        {id: 'item-2', order: 2},
      ]),
    ]);
  });

  it('renumbers from array position, ignoring stored order values', async () => {
    withItems([
      item({id: 'a', title: 'Fake Item A', order: 5}),
      item({id: 'b', title: 'Fake Item B', order: 9}),
    ]);
    await pressIcon(await render(), 'chevron-down', 0);
    expect(dispatched()).toEqual([
      reorderCall([
        {id: 'b', order: 0},
        {id: 'a', order: 1},
      ]),
    ]);
  });

  it('passes the item ids through the thunk creator', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'chevron-up', 1);
    expect(reorderAgendaItems).toHaveBeenCalledTimes(1);
    expect(
      (reorderAgendaItems as unknown as jest.Mock).mock.calls[0][0],
    ).toEqual(
      reorderCall([
        {id: 'item-2', order: 0},
        {id: 'item-1', order: 1},
        {id: 'item-3', order: 2},
      ]).arg,
    );
  });

  it('does not reorder the rendered list itself (the store does)', async () => {
    withItems(threeItems());
    const root = await render();
    await pressIcon(root, 'chevron-up', 1);
    expect(cardTitles(root)).toEqual([
      'Fake Item One',
      'Fake Item Two',
      'Fake Item Three',
    ]);
  });

  it('shows no alert on success', async () => {
    withItems(threeItems());
    await pressIcon(await render(), 'chevron-down', 0);
    expect(alerts()).toEqual([]);
  });

  it('alerts when the reorder is rejected', async () => {
    withItems(threeItems());
    mockDispatch.mockReturnValue(rejecting('Failed to reorder agenda items'));
    await pressIcon(await render(), 'chevron-up', 1);
    expect(alerts()).toEqual([['Error', 'Failed to reorder items.']]);
  });

  it('alerts the same way when moving down is rejected', async () => {
    withItems(threeItems());
    mockDispatch.mockReturnValue(rejecting(new Error('boom')));
    await pressIcon(await render(), 'chevron-down', 1);
    expect(alerts()).toEqual([['Error', 'Failed to reorder items.']]);
  });
});

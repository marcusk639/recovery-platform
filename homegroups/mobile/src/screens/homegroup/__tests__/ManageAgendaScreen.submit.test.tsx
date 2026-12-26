import {
  addAgendaItem,
  addCall,
  alerts,
  DESCRIPTION,
  dispatched,
  fillAdd,
  input,
  item,
  MINUTES,
  mockNavigate,
  openAdd,
  pickPresenter,
  pressIcon,
  pressText,
  render,
  setUp,
  textNode,
  threeItems,
  TITLE,
  type,
  updateAgendaItem,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: the add and edit submissions, their payloads,
// and the success alerts and form reset.
setUp();

describe('ManageAgendaScreen — add', () => {
  it('dispatches the trimmed item with order 0 on an empty agenda', async () => {
    const root = await render();
    await fillAdd(root, {title: '  Fake Title  ', description: '  Fake desc '});
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({description: 'Fake desc'})]);
    expect(addAgendaItem).toHaveBeenCalledTimes(1);
  });

  it('appends with order = current item count', async () => {
    withItems(threeItems());
    const root = await render();
    await fillAdd(root);
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({order: 3})]);
  });

  it('uses the count even when stored orders have gaps', async () => {
    withItems([item({id: 'a', order: 0}), item({id: 'b', order: 5})]);
    const root = await render();
    await fillAdd(root);
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({order: 2})]);
  });

  it('sends a whitespace description as undefined', async () => {
    const root = await render();
    await fillAdd(root, {description: '   '});
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({})]);
  });

  it.each([
    ['10', 10],
    ['007', 7],
    ['0', 0],
    ['1.9', 1],
    ['-5', -5],
    ['5x', 5],
  ])('parses minutes %p as %p', async (minutes, parsed) => {
    const root = await render();
    await fillAdd(root, {minutes});
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({timeAllotted: parsed})]);
  });

  it('sends NaN for non-numeric minutes', async () => {
    const root = await render();
    await fillAdd(root, {minutes: 'abc'});
    await pressText(root, 'Add Item');
    expect(dispatched()[0].arg.item.timeAllotted).toBeNaN();
  });

  it('sends the chosen type and the member userId as presenter', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, TITLE, 'Fake Title');
    await pressText(root, 'Election');
    await pickPresenter(root, 'Fake Member B');
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([
      addCall({type: 'election', presenter: 'member-b'}),
    ]);
  });

  it('falls back to the member document id when there is no userId', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, TITLE, 'Fake Title');
    await pickPresenter(root, 'Fake Member C');
    await pressText(root, 'Add Item');
    expect(dispatched()).toEqual([addCall({presenter: 'member-c'})]);
  });

  it('alerts success, closes the form and resets it', async () => {
    const root = await render();
    await fillAdd(root, {description: 'Fake desc', minutes: '4'});
    await pressText(root, 'Report');
    await pressText(root, 'Add Item');
    expect(alerts()).toEqual([['Success', 'Agenda item added.']]);
    expect(textNode(root, 'Add Agenda Item')).toBeUndefined();
    await openAdd(root);
    expect(
      [TITLE, DESCRIPTION, MINUTES].map(p => input(root, p).props.value),
    ).toEqual(['', '', '']);
    expect(textNode(root, 'Select presenter...')).toBeDefined();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('ManageAgendaScreen — edit', () => {
  const editable = () =>
    item({
      id: 'item-7',
      title: 'Fake Item One',
      description: 'Fake description',
      type: 'report',
      presenter: 'member-b',
      timeAllotted: 12,
      order: 4,
    });

  it('dispatches updates for the edited item without order or status', async () => {
    withItems([editable()]);
    const root = await render();
    await pressIcon(root, 'pencil');
    await type(root, TITLE, ' Fake Renamed ');
    await pressText(root, 'Save Changes');
    expect(dispatched()).toEqual([
      {
        type: 'agenda/update',
        arg: {
          meetingId: 'meeting-1',
          itemId: 'item-7',
          updates: {
            title: 'Fake Renamed',
            description: 'Fake description',
            type: 'report',
            presenter: 'member-b',
            timeAllotted: 12,
          },
        },
      },
    ]);
    expect(updateAgendaItem).toHaveBeenCalledTimes(1);
    expect(addAgendaItem).not.toHaveBeenCalled();
  });

  it('sends undefined for a cleared description and allotment', async () => {
    withItems([editable()]);
    const root = await render();
    await pressIcon(root, 'pencil');
    await type(root, DESCRIPTION, '');
    await type(root, MINUTES, '');
    await pressText(root, 'Save Changes');
    const {updates} = dispatched()[0].arg;
    expect(updates).toHaveProperty('description', undefined);
    expect(updates).toHaveProperty('timeAllotted', undefined);
  });

  it('edits the card that was tapped', async () => {
    withItems(threeItems());
    const root = await render();
    await pressIcon(root, 'pencil', 2);
    await pressText(root, 'Save Changes');
    expect(dispatched()[0].arg.itemId).toBe('item-3');
    expect(dispatched()[0].arg.updates.title).toBe('Fake Item Three');
  });

  it('alerts success and the next add is a fresh add', async () => {
    withItems([editable()]);
    const root = await render();
    await pressIcon(root, 'pencil');
    await pressText(root, 'Save Changes');
    expect(alerts()).toEqual([['Success', 'Agenda item updated.']]);
    expect(textNode(root, 'Edit Agenda Item')).toBeUndefined();
    await openAdd(root);
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
    expect(textNode(root, 'Add Item')).toBeDefined();
  });
});

import {StyleSheet} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  alerts,
  DESCRIPTION,
  icons,
  input,
  item,
  MINUTES,
  mockDispatch,
  modals,
  openAdd,
  pickPresenter,
  pressIcon,
  pressText,
  render,
  resetState,
  setUp,
  textNode,
  texts,
  TITLE,
  type,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: the add/edit form, its presenter picker and its
// validation.
setUp();

const TYPE_LABELS = [
  'Old Business',
  'New Business',
  'Report',
  'Election',
  'Other',
];

const selectedTypes = (root: ReactTestInstance) =>
  TYPE_LABELS.filter(
    label =>
      StyleSheet.flatten(textNode(root, label).props.style).color === '#FFFFFF',
  );

const values = (root: ReactTestInstance) =>
  [TITLE, DESCRIPTION, MINUTES].map(p => input(root, p).props.value);

const presenterLabel = (root: ReactTestInstance) =>
  texts(root).find(
    t => t === 'Select presenter...' || t.startsWith('Fake Member'),
  );

describe('ManageAgendaScreen — add form', () => {
  it('opens a blank Add Agenda Item form from the plus button', async () => {
    const root = await render();
    await openAdd(root);
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
    expect(values(root)).toEqual(['', '', '']);
    expect(selectedTypes(root)).toEqual(['New Business']);
    expect(presenterLabel(root)).toBe('Select presenter...');
    expect(textNode(root, 'Add Item')).toBeDefined();
  });

  it('lists the field labels in order', async () => {
    const root = await render();
    await openAdd(root);
    expect(
      texts(root).filter(
        t =>
          ['Title *', 'Description', 'Type *', 'Presenter *'].includes(t) ||
          t.startsWith('Time Allotted'),
      ),
    ).toEqual([
      'Title *',
      'Description',
      'Type *',
      'Presenter *',
      'Time Allotted (minutes)',
    ]);
  });

  it('caps the title at 100 and minutes at 3 characters, numeric keyboard', async () => {
    const root = await render();
    await openAdd(root);
    expect(input(root, TITLE).props.maxLength).toBe(100);
    expect(input(root, MINUTES).props).toMatchObject({
      maxLength: 3,
      keyboardType: 'numeric',
    });
    expect(input(root, DESCRIPTION).props).toMatchObject({
      multiline: true,
      numberOfLines: 3,
    });
    expect(input(root, DESCRIPTION).props.maxLength).toBeUndefined();
  });

  it.each(TYPE_LABELS)('selecting %s highlights only it', async label => {
    const root = await render();
    await openAdd(root);
    await pressText(root, label);
    expect(selectedTypes(root)).toEqual([label]);
  });

  it('greys the presenter placeholder until one is chosen', async () => {
    const root = await render();
    await openAdd(root);
    const colour = () =>
      StyleSheet.flatten(textNode(root, presenterLabel(root)!).props.style)
        .color;
    expect(colour()).toBe('#9E9E9E');
    await pickPresenter(root, 'Fake Member B');
    expect(colour()).toBe('#212121');
  });
});

describe('ManageAgendaScreen — presenter picker', () => {
  it('lists every group member with no check before a pick', async () => {
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    expect(textNode(root, 'Select Presenter')).toBeDefined();
    expect(texts(root).filter(t => t.startsWith('Fake Member'))).toEqual([
      'Fake Member A',
      'Fake Member B',
      'Fake Member C',
    ]);
    expect(icons(root, 'check')).toHaveLength(0);
  });

  it('shows the picked member name and closes the picker', async () => {
    const root = await render();
    await openAdd(root);
    await pickPresenter(root, 'Fake Member B');
    expect(textNode(root, 'Select Presenter')).toBeUndefined();
    expect(presenterLabel(root)).toBe('Fake Member B');
  });

  it('checks the current presenter when reopened', async () => {
    const root = await render();
    await openAdd(root);
    await pickPresenter(root, 'Fake Member B');
    await pressIcon(root, 'chevron-right');
    const check = icons(root, 'check');
    expect(check).toHaveLength(1);
    expect(
      check[0].parent?.findByProps({children: 'Fake Member B'}),
    ).toBeDefined();
  });

  it('closes from its close button without changing the presenter', async () => {
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    await pressIcon(root, 'close', 1);
    expect(textNode(root, 'Select Presenter')).toBeUndefined();
    expect(presenterLabel(root)).toBe('Select presenter...');
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
  });

  it('closes on the hardware back request', async () => {
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    await act(async () => modals(root)[1].props.onRequestClose());
    expect(textNode(root, 'Select Presenter')).toBeUndefined();
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
  });

  it('says No members found for an empty group', async () => {
    resetState({members: {}});
    const root = await render();
    await openAdd(root);
    await pressIcon(root, 'chevron-right');
    expect(textNode(root, 'No members found')).toBeDefined();
  });
});

describe('ManageAgendaScreen — validation', () => {
  it('requires a title first', async () => {
    const root = await render();
    await openAdd(root);
    await pressText(root, 'Add Item');
    expect(alerts()).toEqual([
      ['Validation Error', 'Please enter a title for the agenda item.'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('treats a whitespace-only title as missing, even with a presenter', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, TITLE, '   ');
    await pickPresenter(root, 'Fake Member A');
    await pressText(root, 'Add Item');
    expect(alerts()).toEqual([
      ['Validation Error', 'Please enter a title for the agenda item.'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('requires a presenter once there is a title', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, TITLE, 'Fake Title');
    await pressText(root, 'Add Item');
    expect(alerts()).toEqual([
      ['Validation Error', 'Please select a presenter.'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('keeps the form open and filled after a validation error', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, TITLE, 'Fake Title');
    await type(root, MINUTES, '5');
    await pressText(root, 'Add Item');
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
    expect(values(root)).toEqual(['Fake Title', '', '5']);
  });
});

describe('ManageAgendaScreen — edit form', () => {
  it('prefills every field from the item', async () => {
    withItems([
      item({
        title: 'Fake Item One',
        description: 'Fake description',
        type: 'election',
        presenter: 'member-b',
        timeAllotted: 12,
      }),
    ]);
    const root = await render();
    await pressIcon(root, 'pencil');
    expect(textNode(root, 'Edit Agenda Item')).toBeDefined();
    expect(values(root)).toEqual(['Fake Item One', 'Fake description', '12']);
    expect(selectedTypes(root)).toEqual(['Election']);
    expect(presenterLabel(root)).toBe('Fake Member B');
    expect(textNode(root, 'Save Changes')).toBeDefined();
  });

  it('prefills blanks for a missing description and allotment', async () => {
    withItems([item()]);
    const root = await render();
    await pressIcon(root, 'pencil');
    expect(values(root)).toEqual(['Fake Item One', '', '']);
  });

  it('prefills "0" for a zero allotment', async () => {
    withItems([item({timeAllotted: 0})]);
    const root = await render();
    await pressIcon(root, 'pencil');
    expect(input(root, MINUTES).props.value).toBe('0');
  });

  it('shows Unknown for a presenter who left the group', async () => {
    withItems([item({presenter: 'gone'})]);
    const root = await render();
    await pressIcon(root, 'pencil');
    expect(texts(root)).toContain('Unknown');
  });
});

describe('ManageAgendaScreen — closing resets the form', () => {
  it('the close button clears an edit so the next add is blank', async () => {
    withItems([item({description: 'Fake description', timeAllotted: 3})]);
    const root = await render();
    await pressIcon(root, 'pencil');
    await pressIcon(root, 'close', 0);
    expect(textNode(root, 'Edit Agenda Item')).toBeUndefined();
    await openAdd(root);
    expect(textNode(root, 'Add Agenda Item')).toBeDefined();
    expect(values(root)).toEqual(['', '', '']);
    expect(selectedTypes(root)).toEqual(['New Business']);
    expect(presenterLabel(root)).toBe('Select presenter...');
  });

  it('the back request also clears the form', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, TITLE, 'Fake Title');
    await pressText(root, 'Report');
    await act(async () => modals(root)[0].props.onRequestClose());
    expect(textNode(root, 'Add Agenda Item')).toBeUndefined();
    await openAdd(root);
    expect(values(root)).toEqual(['', '', '']);
    expect(selectedTypes(root)).toEqual(['New Business']);
  });

  it('reopening add after typing discards the draft', async () => {
    const root = await render();
    await openAdd(root);
    await type(root, DESCRIPTION, 'Fake draft');
    await pressIcon(root, 'close', 0);
    await openAdd(root);
    expect(values(root)).toEqual(['', '', '']);
  });
});

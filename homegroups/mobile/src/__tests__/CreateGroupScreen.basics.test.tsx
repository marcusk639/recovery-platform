import {ActivityIndicator, StyleSheet} from 'react-native';
import {
  act,
  alertCalls,
  back,
  byTestID,
  hasText,
  inputProps,
  isIDDisabled,
  lastProps,
  mockGoBack,
  mockRoute,
  mockState,
  next,
  press,
  pressableFor,
  render,
  resetState,
  setUp,
  testIDs,
  texts,
  typeInto,
  updateState,
} from './createGroupHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;

const PROGRESS = [
  '1',
  'Group Basics',
  '2',
  'Meeting Schedule',
  '3',
  'Location',
  '4',
  'Payment',
];

const fieldErrors = (root: Root) =>
  byTestID(root, 'input-error').map(n => n.props.children);

const background = (root: Root, label: string) =>
  StyleSheet.flatten(pressableFor(root, label).props.style).backgroundColor;

describe('CreateGroupScreen — step 1, group basics', () => {
  it('opens on step 1 with empty fields and AA selected', async () => {
    const root = await render();
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Group Information',
      'Group Name',
      'Description',
      'Group Type',
      'Alcoholics Anonymous',
      'Narcotics Anonymous',
      'Celebrate Recovery',
      'Custom',
      'Selected: AA',
      'Next',
    ]);
    expect(inputProps(root, 'Enter group name').value).toBe('');
    expect(inputProps(root, 'Enter group description').value).toBe('');
    expect(inputProps(root, 'Enter group description').multiline).toBe(true);
    expect(inputProps(root, 'Enter group description').numberOfLines).toBe(3);
    expect(background(root, 'Alcoholics Anonymous')).toBe('#2196F3');
    expect(background(root, 'Narcotics Anonymous')).toBe('#E0E0E0');
  });

  it('has no Back button on step 1, and Next is enabled', async () => {
    const root = await render();
    expect(testIDs(root)).toEqual([
      'input-label',
      'create-group-name-input',
      'input-label',
      'create-group-description-input',
      'create-group-next-button',
    ]);
    expect(hasText(root, 'Back')).toBe(false);
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(false);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('renders the founded-date picker hidden, with a no-op close', async () => {
    await render();
    const picker = lastProps('DatePicker');
    expect(picker.visible).toBe(false);
    expect(picker.initialDate).toBeUndefined();
    expect(picker.onClose()).toBeUndefined();
  });

  it('keeps the founded date from the hidden picker without showing it', async () => {
    const root = await render();
    const before = texts(root);
    await act(async () => {
      lastProps('DatePicker').onSelect(new Date('2019-05-01T00:00:00.000Z'));
    });
    expect(lastProps('DatePicker').initialDate).toEqual(
      new Date('2019-05-01T00:00:00.000Z'),
    );
    await act(async () => {
      lastProps('DatePicker').onSelect(null);
    });
    expect(lastProps('DatePicker').initialDate).toBeUndefined();
    expect(texts(root)).toEqual(before);
  });

  it('prefills name, description and type from a route meeting', async () => {
    mockRoute.params = {
      meeting: {id: 'm1', name: 'Noon Hope', type: 'NA', day: 'monday'},
    };
    const root = await render();
    expect(inputProps(root, 'Enter group name').value).toBe('Noon Hope Group');
    expect(inputProps(root, 'Enter group description').value).toBe(
      'A recovery group that meets at Noon Hope',
    );
    expect(hasText(root, 'Selected: NA')).toBe(true);
    expect(background(root, 'Narcotics Anonymous')).toBe('#2196F3');
    expect(background(root, 'Alcoholics Anonymous')).toBe('#E0E0E0');
  });
});

describe('CreateGroupScreen — step 1 validation', () => {
  it('requires a name and a description, inline and without an alert', async () => {
    const root = await render();
    await next(root);
    expect(fieldErrors(root)).toEqual([
      'Group name is required',
      'Group description is required',
    ]);
    expect(alertCalls()).toEqual([]);
    expect(hasText(root, 'Group Information')).toBe(true);
  });

  it('treats a blank name as missing', async () => {
    const root = await render();
    await typeInto(root, 'Enter group name', '   ');
    await typeInto(root, 'Enter group description', 'd');
    await next(root);
    expect(fieldErrors(root)).toEqual(['Group name is required']);
  });

  it('requires at least 3 characters', async () => {
    const root = await render();
    await typeInto(root, 'Enter group name', 'ab');
    await typeInto(root, 'Enter group description', 'd');
    await next(root);
    expect(fieldErrors(root)).toEqual([
      'Group name must be at least 3 characters',
    ]);
    expect(hasText(root, 'Group Information')).toBe(true);
  });

  // Bug kept: the length check counts surrounding spaces.
  it('accepts a 1-letter name padded to 3 characters', async () => {
    const root = await render();
    await typeInto(root, 'Enter group name', '  a');
    await typeInto(root, 'Enter group description', 'd');
    await next(root);
    expect(hasText(root, 'Meetings:')).toBe(true);
  });

  it('clears the errors once the fields are fixed', async () => {
    const root = await render();
    await next(root);
    await typeInto(root, 'Enter group name', 'Serenity');
    await typeInto(root, 'Enter group description', 'd');
    expect(fieldErrors(root)).toHaveLength(2);
    await next(root);
    await back(root);
    expect(fieldErrors(root)).toEqual([]);
    expect(inputProps(root, 'Enter group name').value).toBe('Serenity');
  });
});

describe('CreateGroupScreen — group type', () => {
  it('selects a listed type', async () => {
    const root = await render();
    await press(root, 'Celebrate Recovery');
    expect(hasText(root, 'Selected: Celebrate Recovery')).toBe(true);
    expect(background(root, 'Celebrate Recovery')).toBe('#2196F3');
    expect(background(root, 'Alcoholics Anonymous')).toBe('#E0E0E0');
    await press(root, 'Alcoholics Anonymous');
    expect(hasText(root, 'Selected: AA')).toBe(true);
    expect(background(root, 'Alcoholics Anonymous')).toBe('#2196F3');
  });

  it('opens the custom input and hides the selection while it is open', async () => {
    const root = await render();
    await press(root, 'Custom');
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Group Information',
      'Group Name',
      'Description',
      'Group Type',
      'Alcoholics Anonymous',
      'Narcotics Anonymous',
      'Celebrate Recovery',
      'Custom',
      'Custom Group Type',
      'Save',
      'Next',
    ]);
    expect(background(root, 'Custom')).toBe('#2196F3');
    expect(background(root, 'Alcoholics Anonymous')).toBe('#E0E0E0');
  });

  it('alerts when the custom type is blank', async () => {
    const root = await render();
    await press(root, 'Custom');
    await typeInto(root, 'Enter custom group type', '   ');
    await press(root, 'Save');
    expect(alertCalls()).toEqual([
      ['Error', 'Please enter a custom group type'],
    ]);
    expect(hasText(root, 'Custom Group Type')).toBe(true);
  });

  it('saves a trimmed custom type, which no button highlights', async () => {
    const root = await render();
    await press(root, 'Custom');
    await typeInto(root, 'Enter custom group type', '  Peer Support ');
    await press(root, 'Save');
    expect(hasText(root, 'Selected: Peer Support')).toBe(true);
    expect(hasText(root, 'Custom Group Type')).toBe(false);
    for (const label of [
      'Alcoholics Anonymous',
      'Narcotics Anonymous',
      'Celebrate Recovery',
      'Custom',
    ]) {
      expect(background(root, label)).toBe('#E0E0E0');
    }
  });

  it('keeps the typed custom type when the input is reopened', async () => {
    const root = await render();
    await press(root, 'Custom');
    await typeInto(root, 'Enter custom group type', 'Peer');
    await press(root, 'Narcotics Anonymous');
    expect(hasText(root, 'Selected: NA')).toBe(true);
    await press(root, 'Custom');
    expect(inputProps(root, 'Enter custom group type').value).toBe('Peer');
  });
});

describe('CreateGroupScreen — store status and errors', () => {
  it('alerts a groups error already in the store on mount', async () => {
    resetState({error: 'Old failure'});
    await render();
    expect(alertCalls()).toEqual([['Error', 'Old failure']]);
  });

  it('alerts each new store error once', async () => {
    await render();
    await updateState({error: 'Card declined'});
    await updateState({status: 'failed'});
    expect(alertCalls()).toEqual([['Error', 'Card declined']]);
    await updateState({error: null});
    await updateState({error: 'Card declined'});
    expect(alertCalls()).toEqual([
      ['Error', 'Card declined'],
      ['Error', 'Card declined'],
    ]);
  });

  it('shows the overlay spinner and disables Next while loading', async () => {
    resetState({status: 'loading'});
    const root = await render();
    const spinner = root.findByType(ActivityIndicator);
    expect(spinner.props.size).toBe('large');
    expect(spinner.props.color).toBe('#2196F3');
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
    await typeInto(root, 'Enter group name', 'Serenity');
    await typeInto(root, 'Enter group description', 'd');
    await next(root);
    expect(hasText(root, 'Group Information')).toBe(true);
  });

  it('disables Back too while loading', async () => {
    const root = await render();
    await typeInto(root, 'Enter group name', 'Serenity');
    await typeInto(root, 'Enter group description', 'd');
    await next(root);
    await updateState({status: 'loading'});
    expect(isIDDisabled(root, 'create-group-back-button')).toBe(true);
    await back(root);
    expect(hasText(root, 'Meetings:')).toBe(true);
    expect(mockState.status).toBe('loading');
  });

  it('shows no spinner when idle', async () => {
    const root = await render();
    expect(root.findAllByType(ActivityIndicator)).toEqual([]);
  });
});

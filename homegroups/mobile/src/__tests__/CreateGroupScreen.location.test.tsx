import {
  alertCalls,
  back,
  fillMeeting,
  flipSwitch,
  hasText,
  inputProps,
  lastProps,
  mockProps,
  next,
  pickLocation,
  render,
  setUp,
  switchFor,
  texts,
  toStep2,
  typeInto,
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
const DEFAULT_HELP =
  'If not specified, the location of the first meeting will be used as the group location';
const DISCOVERY =
  'This will be the central location for your group and will be used for member searches and group discovery.';
const REFERRAL_HELP =
  'Have a referral code from another group admin? Enter it here.';

async function toStep3(): Promise<Root> {
  const root = await render();
  await toStep2(root);
  await fillMeeting(root);
  await next(root);
  return root;
}

const groupPicker = () => {
  const picker = lastProps('LocationPicker');
  expect(picker.label).toBe('Group Address');
  return picker;
};

describe('CreateGroupScreen — step 3, group location', () => {
  it('defaults to the first meeting location', async () => {
    const root = await toStep3();
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Group Location',
      'Set specific group location',
      DEFAULT_HELP,
      DISCOVERY,
      'Referral Code (optional)',
      REFERRAL_HELP,
      'Back',
      'Next',
    ]);
    const sw = switchFor(root, 'Set specific group location');
    expect(sw.props.value).toBe(false);
    expect(sw.props.trackColor).toEqual({false: '#E0E0E0', true: '#90CAF9'});
    expect(sw.props.thumbColor).toBe('#FFFFFF');
  });

  it('moves on to step 4 without a custom location', async () => {
    const root = await toStep3();
    await next(root);
    expect(alertCalls()).toEqual([]);
    expect(hasText(root, 'Payment Information')).toBe(true);
  });

  it('asks for a name and an address when the switch is on', async () => {
    const root = await toStep3();
    const pickersBefore = mockProps.LocationPicker.length;
    await flipSwitch(root, 'Set specific group location', true);
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Group Location',
      'Set specific group location',
      'Specify a location for the group',
      'Location Name',
      DISCOVERY,
      'Referral Code (optional)',
      REFERRAL_HELP,
      'Back',
      'Next',
    ]);
    expect(mockProps.LocationPicker.length).toBeGreaterThan(pickersBefore);
    expect(groupPicker().initialAddress).toBe('');
    expect(groupPicker().initialLocation).toBeUndefined();
    expect(
      switchFor(root, 'Set specific group location').props.thumbColor,
    ).toBe('#2196F3');
  });

  it('requires the address first, with an alert and an inline error', async () => {
    const root = await toStep3();
    await flipSwitch(root, 'Set specific group location', true);
    await typeInto(root, 'Enter location name', 'Grace Church');
    await next(root);
    expect(alertCalls()).toEqual([['Error', 'Group address is required']]);
    expect(hasText(root, 'Group address is required')).toBe(true);
    expect(hasText(root, 'Group Location')).toBe(true);
  });

  it('then requires the location name', async () => {
    const root = await toStep3();
    await flipSwitch(root, 'Set specific group location', true);
    await pickLocation({address: '7 Main Street', city: 'Ogdenville'});
    await next(root);
    expect(alertCalls()).toEqual([
      ['Error', 'Group location name is required'],
    ]);
    expect(hasText(root, 'Group location name is required')).toBe(true);
    expect(hasText(root, 'Group address is required')).toBe(false);
  });

  it('fills the name from the picked place and formats the address', async () => {
    const root = await toStep3();
    await flipSwitch(root, 'Set specific group location', true);
    await pickLocation({
      address: '7 Main Street',
      city: 'Ogdenville',
      state: 'OR',
      zip: '97001',
      placeName: 'Grace Church',
      latitude: 45,
      longitude: -122,
    });
    expect(inputProps(root, 'Enter location name').value).toBe('Grace Church');
    expect(groupPicker().initialAddress).toBe(
      '7 Main Street, Ogdenville, OR 97001',
    );
    await next(root);
    expect(alertCalls()).toEqual([]);
    expect(hasText(root, 'Payment Information')).toBe(true);
  });

  it('keeps a typed name when the place has none', async () => {
    const root = await toStep3();
    await flipSwitch(root, 'Set specific group location', true);
    await typeInto(root, 'Enter location name', 'Our Room');
    await pickLocation({address: '7 Main Street', placeName: ''});
    expect(inputProps(root, 'Enter location name').value).toBe('Our Room');
  });

  // Bug kept: missing parts leave empty slots in the shown address.
  it('shows empty slots for missing address parts', async () => {
    const root = await toStep3();
    await flipSwitch(root, 'Set specific group location', true);
    await pickLocation({address: '7 Main Street', zip: '97001'});
    expect(groupPicker().initialAddress).toBe('7 Main Street, ,  97001');
  });

  it('keeps the custom location and its error after the switch goes off and on', async () => {
    const root = await toStep3();
    await flipSwitch(root, 'Set specific group location', true);
    await typeInto(root, 'Enter location name', 'Our Room');
    await next(root);
    await flipSwitch(root, 'Set specific group location', false);
    expect(hasText(root, DEFAULT_HELP)).toBe(true);
    expect(hasText(root, 'Group address is required')).toBe(false);
    await flipSwitch(root, 'Set specific group location', true);
    expect(inputProps(root, 'Enter location name').value).toBe('Our Room');
    expect(hasText(root, 'Group address is required')).toBe(true);
  });

  it('goes back to the meeting schedule with the meeting intact', async () => {
    const root = await toStep3();
    await back(root);
    expect(hasText(root, 'Meetings:')).toBe(true);
    expect(inputProps(root, 'Enter location name').value).toBe('Hall');
    expect(lastProps('LocationPicker').initialAddress).toBe('1 Elm Street');
  });
});

describe('CreateGroupScreen — referral code', () => {
  it('upper-cases the code as it is typed', async () => {
    const root = await toStep3();
    const input = () => inputProps(root, 'e.g. JOHN2024');
    expect(input().value).toBe('');
    expect(input().autoCapitalize).toBe('characters');
    await typeInto(root, 'e.g. JOHN2024', ' abc12 ');
    expect(input().value).toBe(' ABC12 ');
  });

  it('keeps the code across steps', async () => {
    const root = await toStep3();
    await typeInto(root, 'e.g. JOHN2024', 'abc');
    await back(root);
    await next(root);
    expect(inputProps(root, 'e.g. JOHN2024').value).toBe('ABC');
  });
});

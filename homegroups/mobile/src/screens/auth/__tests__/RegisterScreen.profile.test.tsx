/**
 * RegisterScreen step 2 (profile and privacy): the name field and its
 * validation, the three switches, the recovery-date picker, and Back.
 */
import {
  atStep2,
  button,
  buttonById,
  datePicker,
  field,
  mockRegisterWithEmail,
  press,
  settle,
  setup,
  stepTitle,
  switchFor,
  teardown,
  textNode,
  texts,
  toggle,
  touchable,
  type,
} from '../../../__tests__/registerScreenHarness';
import type {ReactTestInstance} from 'react-test-renderer';

beforeEach(setup);
afterEach(teardown);

const SWITCHES = [
  'Use first initial only',
  'Share recovery date with groups',
  'Allow direct messages',
];
const switchState = (root: ReactTestInstance) =>
  SWITCHES.map(label => {
    const {value, thumbColor, trackColor} = switchFor(root, label).props;
    return {value, thumbColor, trackColor};
  });
const TRACK = {false: '#E0E0E0', true: '#90CAF9'};
const dateButtonText = (root: ReactTestInstance) =>
  texts(touchable(root, 'register-datepicker-button'))[0];
const continueStep = (root: ReactTestInstance) =>
  press(buttonById(root, 'register-continue-button'));

describe('step 2 content', () => {
  it('renders the copy, sections and helper texts', async () => {
    const root = await atStep2();
    expect(stepTitle(root)).toEqual(['Your Profile']);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        "We respect your anonymity. Only enter information you're comfortable sharing.",
        'If enabled, only your first initial will be shown to other users (e.g., "J.")',
        'Recovery Date (Optional)',
        'This is used only for calculating sobriety time and optional celebrations.',
        'Privacy Settings',
        'Allow your recovery date to be visible to members of your home groups.',
        'Allow other members to send you private messages. You can change this later.',
      ]),
    );
  });

  it('configures the display name field', async () => {
    const root = await atStep2();
    const {label, placeholder, value, error} = field(
      root,
      'register-displayname-input',
    ).props;
    expect({label, placeholder, value, error}).toEqual({
      label: 'Display Name',
      placeholder: 'First name or nickname',
      value: '',
      error: '',
    });
  });

  it('starts with only direct messages allowed', async () => {
    const root = await atStep2();
    expect(switchState(root)).toEqual([
      {value: false, thumbColor: '#FFFFFF', trackColor: TRACK},
      {value: false, thumbColor: '#FFFFFF', trackColor: TRACK},
      {value: true, thumbColor: '#2196F3', trackColor: TRACK},
    ]);
  });

  it('flips each switch and its thumb colour independently', async () => {
    const root = await atStep2();
    await toggle(switchFor(root, SWITCHES[0]));
    expect(switchState(root).map(s => [s.value, s.thumbColor])).toEqual([
      [true, '#2196F3'],
      [false, '#FFFFFF'],
      [true, '#2196F3'],
    ]);
    await toggle(switchFor(root, SWITCHES[1]));
    await toggle(switchFor(root, SWITCHES[2]));
    expect(switchState(root).map(s => [s.value, s.thumbColor])).toEqual([
      [true, '#2196F3'],
      [true, '#2196F3'],
      [false, '#FFFFFF'],
    ]);
  });

  it('shows Back (outline) and Continue buttons', async () => {
    const root = await atStep2();
    expect(button(root, 'Back').props.variant).toBe('outline');
    expect(button(root, 'Back').props.disabled).toBeUndefined();
    expect(buttonById(root, 'register-continue-button').props.title).toBe(
      'Continue',
    );
  });
});

describe('step 2 navigation', () => {
  it.each([[''], ['   ']])('requires a name (%p)', async name => {
    const root = await atStep2();
    await type(root, 'register-displayname-input', name);
    await continueStep(root);
    expect(field(root, 'register-displayname-input').props.error).toBe(
      'Name is required',
    );
    expect(stepTitle(root)).toEqual(['Your Profile']);
  });

  it('accepts a one-character name and clears the error', async () => {
    const root = await atStep2();
    await continueStep(root);
    await type(root, 'register-displayname-input', 'J');
    await continueStep(root);
    expect(stepTitle(root)).toEqual(['Terms of Service & Privacy']);
    await press(button(root, 'Back'));
    expect(field(root, 'register-displayname-input').props.error).toBe('');
    expect(field(root, 'register-displayname-input').props.value).toBe('J');
    expect(mockRegisterWithEmail).not.toHaveBeenCalled();
  });

  it('goes back to step 1 without validating the name', async () => {
    const root = await atStep2();
    await press(button(root, 'Back'));
    expect(stepTitle(root)).toEqual(['Create Your Account']);
  });

  it('keeps switch values across a round trip', async () => {
    const root = await atStep2();
    await toggle(switchFor(root, SWITCHES[0]));
    await press(button(root, 'Back'));
    await press(buttonById(root, 'register-next-button'));
    expect(switchState(root).map(s => s.value)).toEqual([true, false, true]);
  });

  it('keeps a name error through step 1 validation', async () => {
    const root = await atStep2();
    await continueStep(root);
    await press(button(root, 'Back'));
    await press(buttonById(root, 'register-next-button'));
    expect(stepTitle(root)).toEqual(['Your Profile']);
    expect(field(root, 'register-displayname-input').props.error).toBe(
      'Name is required',
    );
  });
});

describe('recovery date picker', () => {
  it('starts closed, on today, with no future dates', async () => {
    const before = Date.now();
    const root = await atStep2();
    const after = Date.now();
    const {visible, initialDate, maxDate} = datePicker(root).props;
    expect(visible).toBe(false);
    for (const d of [initialDate, maxDate]) {
      expect(d).toBeInstanceOf(Date);
      expect(d.getTime()).toBeGreaterThanOrEqual(before);
      expect(d.getTime()).toBeLessThanOrEqual(after);
    }
    expect(dateButtonText(root)).toBe('Select your recovery date');
  });

  it('opens on press and closes on cancel', async () => {
    const root = await atStep2();
    await press(touchable(root, 'register-datepicker-button'));
    expect(datePicker(root).props.visible).toBe(true);
    await settle(() => datePicker(root).props.onClose());
    expect(datePicker(root).props.visible).toBe(false);
    expect(dateButtonText(root)).toBe('Select your recovery date');
  });

  it('stores the picked day as YYYY-MM-DD (UTC) and shows it', async () => {
    const root = await atStep2();
    await press(touchable(root, 'register-datepicker-button'));
    const picked = new Date(Date.UTC(2020, 4, 15, 12));
    await settle(() => datePicker(root).props.onSelect(picked));
    expect(datePicker(root).props.visible).toBe(false);
    // Parsed back from the stored string, so it is UTC midnight.
    expect(datePicker(root).props.initialDate.getTime()).toBe(
      Date.UTC(2020, 4, 15),
    );
    const shown = new Date('2020-05-15').toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    expect(shown).toMatch(/^May 1[45], 2020$/);
    expect(dateButtonText(root)).toBe(shown);
    expect(textNode(root, shown)).toBeTruthy();
  });

  it('closes and keeps the old date when nothing is picked', async () => {
    const root = await atStep2();
    await press(touchable(root, 'register-datepicker-button'));
    await settle(() =>
      datePicker(root).props.onSelect(new Date(Date.UTC(2019, 0, 2, 12))),
    );
    const shown = dateButtonText(root);
    await press(touchable(root, 'register-datepicker-button'));
    await settle(() => datePicker(root).props.onSelect(undefined));
    expect(datePicker(root).props.visible).toBe(false);
    expect(dateButtonText(root)).toBe(shown);
    expect(datePicker(root).props.initialDate.getTime()).toBe(
      Date.UTC(2019, 0, 2),
    );
  });
});

/**
 * EditMeetingInstanceScreen: the editable fields, the online/in-person swap,
 * the switches, and the step-study field with its 1-12 input filter.
 */
import {
  flipSwitch,
  hasInput,
  hasText,
  inputFor,
  makeInstance,
  render,
  setInstance,
  setUp,
  switchFor,
  texts,
  typeInto,
  valueOf,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

const STEP = 'Enter step number (1-12)';

describe('location fields', () => {
  it('swaps the in-person fields for the online ones when Online is turned on', async () => {
    const tree = await render();
    await flipSwitch(tree.root, 'Online Meeting', true);

    expect(hasInput(tree.root, 'https://...')).toBe(true);
    expect(
      hasInput(tree.root, 'Additional information for online meeting'),
    ).toBe(true);
    for (const p of [
      'Building name, room number, etc.',
      'Street address',
      'City',
      'State',
      'ZIP',
    ]) {
      expect(hasInput(tree.root, p)).toBe(false);
    }
    expect(hasText(tree.root, 'Meeting Link')).toBe(true);
    expect(hasText(tree.root, 'Online Notes')).toBe(true);
    expect(hasText(tree.root, 'ZIP Code')).toBe(false);
  });

  it('keeps hidden in-person edits when toggling Online on and off', async () => {
    const tree = await render();
    await typeInto(tree.root, 'City', 'Kept');
    await flipSwitch(tree.root, 'Online Meeting', true);
    await flipSwitch(tree.root, 'Online Meeting', false);

    expect(valueOf(tree.root, 'City')).toBe('Kept');
  });

  it('configures each in-person input', async () => {
    const tree = await render();

    expect(inputFor(tree.root, 'State').props).toMatchObject({
      maxLength: 2,
      autoCapitalize: 'characters',
    });
    expect(inputFor(tree.root, 'ZIP').props).toMatchObject({
      keyboardType: 'numeric',
      maxLength: 10,
    });
  });

  it('configures each online input', async () => {
    setInstance(makeInstance({isOnline: true}));
    const tree = await render();

    expect(inputFor(tree.root, 'https://...').props).toMatchObject({
      autoCapitalize: 'none',
      keyboardType: 'url',
    });
    expect(
      inputFor(tree.root, 'Additional information for online meeting').props,
    ).toMatchObject({multiline: true, numberOfLines: 3});
  });

  it('accepts typing in every text field', async () => {
    const tree = await render();
    const fields = [
      'Building name, room number, etc.',
      'Street address',
      'City',
      'State',
      'ZIP',
      'Any special notes for this meeting instance',
    ];
    for (const p of fields) {
      await typeInto(tree.root, p, `typed ${p}`);
    }
    for (const p of fields) {
      expect(valueOf(tree.root, p)).toBe(`typed ${p}`);
    }
  });

  it('configures the notice input as multiline', async () => {
    const tree = await render();

    expect(
      inputFor(tree.root, 'Any special notes for this meeting instance').props,
    ).toMatchObject({multiline: true, numberOfLines: 3});
  });
});

describe('switches', () => {
  it.each([
    ['Cancel This Meeting'],
    ['Make This Meeting Public'],
    ['Online Meeting'],
  ])('flips %s on and off', async label => {
    const tree = await render();
    await flipSwitch(tree.root, label, true);
    expect(switchFor(tree.root, label).props.value).toBe(true);
    await flipSwitch(tree.root, label, false);
    expect(switchFor(tree.root, label).props.value).toBe(false);
  });

  it('flips only its own switch', async () => {
    const tree = await render();
    await flipSwitch(tree.root, 'Cancel This Meeting', true);

    expect(switchFor(tree.root, 'Online Meeting').props.value).toBe(false);
    expect(switchFor(tree.root, 'Make This Meeting Public').props.value).toBe(
      false,
    );
  });
});

describe('step study', () => {
  it('hides the step field for other formats', async () => {
    const tree = await render();

    expect(hasText(tree.root, 'Step Study')).toBe(false);
    expect(hasInput(tree.root, STEP)).toBe(false);
  });

  it('shows the step field after the notice for a step study', async () => {
    setInstance(makeInstance({format: 'step_study', currentStep: 4}));
    const tree = await render();

    const all = texts(tree.root);
    expect(all.slice(all.indexOf('Special Notice'))).toEqual([
      'Special Notice',
      'Step Study',
      'Step being studied (1–12)',
      'Save Changes',
    ]);
    expect(inputFor(tree.root, STEP).props).toMatchObject({
      value: '4',
      keyboardType: 'number-pad',
      maxLength: 2,
    });
  });

  it.each([
    [undefined, ''],
    [null, ''],
    [0, '0'],
    [12, '12'],
    ['7', '7'],
  ])('starts the field at %p as %p', async (currentStep, shown) => {
    setInstance(makeInstance({format: 'step_study', currentStep}));
    const tree = await render();

    expect(valueOf(tree.root, STEP)).toBe(shown);
  });

  it.each([
    ['1', '1'],
    ['9', '9'],
    ['12', '12'],
    ['', ''],
    ['1a', '1a'],
    ['3.', '3.'],
    [' 5', ' 5'],
  ])('accepts %p', async (typed, kept) => {
    setInstance(makeInstance({format: 'step_study', currentStep: 4}));
    const tree = await render();
    await typeInto(tree.root, STEP, typed);

    expect(valueOf(tree.root, STEP)).toBe(kept);
  });

  it.each([['0'], ['13'], ['99'], ['-1'], ['a'], ['.5']])(
    'rejects %p and keeps the previous value',
    async typed => {
      setInstance(makeInstance({format: 'step_study', currentStep: 4}));
      const tree = await render();
      await typeInto(tree.root, STEP, typed);

      expect(valueOf(tree.root, STEP)).toBe('4');
    },
  );
});

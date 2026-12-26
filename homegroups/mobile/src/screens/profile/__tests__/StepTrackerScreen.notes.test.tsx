/**
 * StepTrackerScreen characterization: the My Notes card, both the editable own
 * view (sync from the store, save on blur, privacy row) and the sponsor view.
 */
import {
  blurNote,
  hasText,
  icons,
  mockDispatch,
  mockState,
  noteFixture,
  noteInput,
  progressFixture,
  render,
  saveStepNote,
  setUp,
  typeNote,
  updateState,
} from '../../../__tests__/stepTrackerHarness';

setUp();

const PRIVATE = 'Private — only you (and sponsor if shared) can see this';
const SHARED = 'Shared with sponsor';

describe('own view', () => {
  it('starts empty and private when the step has no note', async () => {
    const root = await render();
    expect(hasText(root, 'My Notes')).toBe(true);
    const input = noteInput(root)!;
    expect(input.props.value).toBe('');
    expect(input.props.multiline).toBe(true);
    expect(input.props.numberOfLines).toBe(6);
    expect(hasText(root, PRIVATE)).toBe(true);
    expect(icons(root)).toContain('lock-closed-outline');
    expect(icons(root)).not.toContain('earth-outline');
  });

  it('fills the field from the current step note', async () => {
    mockState.notes = {3: noteFixture(3), 4: noteFixture(4)};
    const root = await render();
    expect(noteInput(root)!.props.value).toBe('Fixture note for step 3');
  });

  it('shows the shared row for a non-private note', async () => {
    mockState.notes = {3: noteFixture(3, {isPrivate: false})};
    const root = await render();
    expect(hasText(root, SHARED)).toBe(true);
    expect(hasText(root, PRIVATE)).toBe(false);
    expect(icons(root)).toContain('earth-outline');
    expect(icons(root)).not.toContain('lock-closed-outline');
  });

  it('ignores notes of other steps', async () => {
    mockState.notes = {2: noteFixture(2, {isPrivate: false})};
    const root = await render();
    expect(noteInput(root)!.props.value).toBe('');
    expect(hasText(root, PRIVATE)).toBe(true);
  });

  it('uses step 1 notes when there is no current step', async () => {
    mockState.progress = progressFixture({
      currentStep: undefined as unknown as number,
    });
    mockState.notes = {1: noteFixture(1)};
    const root = await render();
    expect(noteInput(root)!.props.value).toBe('Fixture note for step 1');
  });

  it('echoes typing into the field without saving', async () => {
    const root = await render();
    mockDispatch.mockClear();
    await typeNote(root, 'Fake typed text');
    expect(noteInput(root)!.props.value).toBe('Fake typed text');
    expect(saveStepNote).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('saves the typed text, step and privacy on blur', async () => {
    mockState.notes = {3: noteFixture(3, {isPrivate: false})};
    const root = await render();
    mockDispatch.mockClear();
    await typeNote(root, 'Fake edited text');
    await blurNote(root);
    expect(saveStepNote).toHaveBeenCalledTimes(1);
    expect(saveStepNote).toHaveBeenCalledWith({
      step: 3,
      content: 'Fake edited text',
      isPrivate: false,
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'stepWork/saveStepNote',
      payload: {step: 3, content: 'Fake edited text', isPrivate: false},
    });
  });

  it('saves an empty private note when blurred untouched', async () => {
    const root = await render();
    await blurNote(root);
    expect(saveStepNote).toHaveBeenCalledWith({
      step: 3,
      content: '',
      isPrivate: true,
    });
  });

  it('saves again on every blur', async () => {
    const root = await render();
    await blurNote(root);
    await typeNote(root, 'Fake second text');
    await blurNote(root);
    expect(saveStepNote).toHaveBeenCalledTimes(2);
    expect((saveStepNote as unknown as jest.Mock).mock.calls[1][0]).toEqual({
      step: 3,
      content: 'Fake second text',
      isPrivate: true,
    });
  });

  it('replaces the field when the store note changes', async () => {
    mockState.notes = {3: noteFixture(3)};
    const root = await render();
    await typeNote(root, 'Fake unsaved text');
    await updateState({
      notes: {3: noteFixture(3, {content: 'Fake reloaded', isPrivate: false})},
    });
    expect(noteInput(root)!.props.value).toBe('Fake reloaded');
    expect(hasText(root, SHARED)).toBe(true);
  });

  it('keeps unsaved typing while the store note object is unchanged', async () => {
    const note = noteFixture(3);
    mockState.notes = {3: note};
    const root = await render();
    await typeNote(root, 'Fake unsaved text');
    await updateState({notes: {3: note}, loading: true});
    expect(noteInput(root)!.props.value).toBe('Fake unsaved text');
  });

  it('resets to empty and private when the note disappears', async () => {
    mockState.notes = {3: noteFixture(3, {isPrivate: false})};
    const root = await render();
    await updateState({notes: {}});
    expect(noteInput(root)!.props.value).toBe('');
    expect(hasText(root, PRIVATE)).toBe(true);
  });

  it('loads the next step note when the current step advances', async () => {
    mockState.notes = {3: noteFixture(3), 4: noteFixture(4)};
    const root = await render();
    await updateState({progress: progressFixture({currentStep: 4})});
    expect(noteInput(root)!.props.value).toBe('Fixture note for step 4');
    await blurNote(root);
    expect(saveStepNote).toHaveBeenLastCalledWith({
      step: 4,
      content: 'Fixture note for step 4',
      isPrivate: true,
    });
  });

  it('clears the field when the next step has no note', async () => {
    mockState.notes = {3: noteFixture(3)};
    const root = await render();
    await updateState({progress: progressFixture({currentStep: 4})});
    expect(noteInput(root)!.props.value).toBe('');
  });
});

describe('sponsor view', () => {
  const sponsee = {userId: 'fake-sponsee-uid', sponseeName: 'Fake Sponsee'};

  it('shows the note read-only, with no field and no privacy row', async () => {
    mockState.notes = {3: noteFixture(3, {isPrivate: false})};
    const root = await render(sponsee);
    expect(noteInput(root)).toBeUndefined();
    expect(hasText(root, 'Fixture note for step 3')).toBe(true);
    expect(hasText(root, SHARED)).toBe(false);
    expect(hasText(root, PRIVATE)).toBe(false);
  });

  it('shows a private note too', async () => {
    mockState.notes = {3: noteFixture(3, {isPrivate: true})};
    const root = await render(sponsee);
    expect(hasText(root, 'Fixture note for step 3')).toBe(true);
  });

  it('says there are no notes when the step has none', async () => {
    const root = await render(sponsee);
    expect(hasText(root, 'No notes for this step.')).toBe(true);
  });

  it('says there are no notes for an empty note', async () => {
    mockState.notes = {3: noteFixture(3, {content: ''})};
    const root = await render(sponsee);
    expect(hasText(root, 'No notes for this step.')).toBe(true);
  });

  it('never saves', async () => {
    mockState.notes = {3: noteFixture(3)};
    await render(sponsee);
    expect(saveStepNote).not.toHaveBeenCalled();
  });
});

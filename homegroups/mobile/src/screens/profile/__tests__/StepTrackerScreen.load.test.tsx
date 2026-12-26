/**
 * StepTrackerScreen characterization: loading on mount, the loading and empty
 * states, the sponsor-view title and Begin Step Work.
 */
import {Alert} from 'react-native';
import {
  failWith,
  hasText,
  loadStepNotes,
  loadStepProgress,
  mockAuth,
  mockDispatch,
  mockNavigation,
  mockState,
  press,
  render,
  setUp,
  spinners,
  texts,
  updateCurrentStep,
  updateState,
} from '../../../__tests__/stepTrackerHarness';

setUp();

const EMPTY_SUBTITLE =
  'Track your journey through the 12 steps. Your progress and notes are private by default.';

describe('loading on mount', () => {
  it('loads the signed-in user progress and notes when there is no userId param', async () => {
    await render();
    expect(loadStepProgress).toHaveBeenCalledTimes(1);
    expect(loadStepProgress).toHaveBeenCalledWith('fake-own-uid');
    expect(loadStepNotes).toHaveBeenCalledTimes(1);
    expect(loadStepNotes).toHaveBeenCalledWith('fake-own-uid');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'stepWork/loadStepProgress',
      payload: 'fake-own-uid',
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'stepWork/loadStepNotes',
      payload: 'fake-own-uid',
    });
  });

  it('loads the sponsee when a userId param is given, not the signed-in user', async () => {
    await render({userId: 'fake-sponsee-uid', sponseeName: 'Fake Sponsee'});
    expect(loadStepProgress).toHaveBeenCalledTimes(1);
    expect(loadStepProgress).toHaveBeenCalledWith('fake-sponsee-uid');
    expect(loadStepNotes).toHaveBeenCalledWith('fake-sponsee-uid');
  });

  it('loads the sponsee even when nobody is signed in', async () => {
    mockAuth.currentUser = null;
    await render({userId: 'fake-sponsee-uid'});
    expect(loadStepProgress).toHaveBeenCalledWith('fake-sponsee-uid');
    expect(loadStepNotes).toHaveBeenCalledWith('fake-sponsee-uid');
  });

  it('dispatches nothing when nobody is signed in and there is no userId', async () => {
    mockAuth.currentUser = null;
    await render();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('treats an empty params object like no params', async () => {
    await render({});
    expect(loadStepProgress).toHaveBeenCalledWith('fake-own-uid');
    expect(hasText(await render({}), 'Sponsor Sharing')).toBe(true);
  });

  it('does not reload when the store re-renders the screen', async () => {
    await render();
    await updateState({loading: true});
    await updateState({loading: false});
    expect(loadStepProgress).toHaveBeenCalledTimes(1);
    expect(loadStepNotes).toHaveBeenCalledTimes(1);
  });
});

describe('sponsor view title', () => {
  it('sets "<name>\'s Step Work" when viewing a sponsee by name', async () => {
    await render({userId: 'fake-sponsee-uid', sponseeName: 'Fake Sponsee'});
    expect(mockNavigation.setOptions).toHaveBeenCalledTimes(1);
    expect(mockNavigation.setOptions).toHaveBeenCalledWith({
      title: "Fake Sponsee's Step Work",
    });
  });

  it('leaves the title alone without a sponsee name', async () => {
    await render({userId: 'fake-sponsee-uid'});
    await render({userId: 'fake-sponsee-uid', sponseeName: ''});
    expect(mockNavigation.setOptions).not.toHaveBeenCalled();
  });

  it('leaves the title alone on the own view, even with a name', async () => {
    await render({sponseeName: 'Fake Sponsee'});
    expect(mockNavigation.setOptions).not.toHaveBeenCalled();
  });
});

describe('loading state', () => {
  it('shows the spinner and loading text while loading with no progress', async () => {
    mockState.progress = null;
    mockState.loading = true;
    const root = await render();
    expect(spinners(root)).toHaveLength(1);
    expect(spinners(root)[0].props.size).toBe('large');
    expect(texts(root)).toEqual(['Loading step progress...']);
  });

  it('keeps showing the loaded progress while a reload is in flight', async () => {
    mockState.loading = true;
    const root = await render();
    expect(hasText(root, 'Loading step progress...')).toBe(false);
    expect(hasText(root, 'My Notes')).toBe(true);
  });

  it('moves from the spinner to the empty state when loading ends without progress', async () => {
    mockState.progress = null;
    mockState.loading = true;
    const root = await render();
    await updateState({loading: false});
    expect(spinners(root)).toHaveLength(0);
    expect(hasText(root, 'Step Work')).toBe(true);
  });
});

describe('empty state', () => {
  it('shows the intro and Begin Step Work on the own view', async () => {
    mockState.progress = null;
    const root = await render();
    expect(texts(root)).toEqual([
      'Step Work',
      EMPTY_SUBTITLE,
      'Begin Step Work',
    ]);
  });

  it('hides Begin Step Work on the sponsor view', async () => {
    mockState.progress = null;
    const root = await render({userId: 'fake-sponsee-uid'});
    expect(texts(root)).toEqual(['Step Work', EMPTY_SUBTITLE]);
  });
});

describe('Begin Step Work', () => {
  beforeEach(() => {
    mockState.progress = null;
  });

  it('sets step 1, then reloads the signed-in user progress', async () => {
    const root = await render();
    mockDispatch.mockClear();
    await press(root, 'Begin Step Work');
    expect(updateCurrentStep).toHaveBeenCalledWith(1);
    expect(mockDispatch.mock.calls.map(c => c[0])).toEqual([
      {type: 'stepWork/updateCurrentStep', payload: 1},
      {type: 'stepWork/loadStepProgress', payload: undefined},
    ]);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('alerts the error message and skips the reload when it fails', async () => {
    const root = await render();
    mockDispatch.mockClear();
    mockDispatch.mockReturnValueOnce(failWith(new Error('fake start failure')));
    await press(root, 'Begin Step Work');
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'fake start failure');
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  });

  it('falls back to a generic message when the error has none', async () => {
    const root = await render();
    mockDispatch.mockReturnValueOnce(failWith({}));
    await press(root, 'Begin Step Work');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to start step work.',
    );
  });

  it('falls back to a generic message for an empty error message', async () => {
    const root = await render();
    mockDispatch.mockReturnValueOnce(failWith(new Error('')));
    await press(root, 'Begin Step Work');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to start step work.',
    );
  });
});

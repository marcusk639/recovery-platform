/**
 * StepTrackerScreen characterization: Mark Step N Complete, its confirmation
 * alert, the in-flight spinner and the error alerts.
 */
import {Alert} from 'react-native';
import {
  act,
  alertButtons,
  completeStep,
  deferred,
  failWith,
  hasText,
  mockDispatch,
  mockResults,
  mockState,
  press,
  pressAlertButton,
  pressableFor,
  progressFixture,
  render,
  setUp,
  spinners,
  startAlertButton,
  ts,
} from '../../../__tests__/stepTrackerHarness';

setUp();

const MESSAGE =
  'This will mark this step as complete and move you to the next step.';

describe('confirmation', () => {
  it('asks to complete the current step with Cancel and Complete', async () => {
    const root = await render();
    await press(root, 'Mark Step 3 Complete');
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect((Alert.alert as jest.Mock).mock.calls[0][0]).toBe(
      'Complete Step 3?',
    );
    expect((Alert.alert as jest.Mock).mock.calls[0][1]).toBe(MESSAGE);
    expect(
      alertButtons().map(({text, style}) => ({text, style})),
    ).toEqual([
      {text: 'Cancel', style: 'cancel'},
      {text: 'Complete', style: 'default'},
    ]);
    expect(completeStep).not.toHaveBeenCalled();
  });

  it('names step 12 in the title of "Complete the Steps"', async () => {
    mockState.progress = progressFixture({currentStep: 12});
    const root = await render();
    await press(root, 'Complete the Steps');
    expect((Alert.alert as jest.Mock).mock.calls[0][0]).toBe(
      'Complete Step 12?',
    );
  });

  it('does nothing on Cancel', async () => {
    const root = await render();
    mockDispatch.mockClear();
    await press(root, 'Mark Step 3 Complete');
    expect(alertButtons()[0].onPress).toBeUndefined();
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});

describe('Complete', () => {
  it('dispatches completeStep with the step and the progress start date', async () => {
    const startedAt = ts('2026-03-01T12:00:00.000Z');
    mockState.progress = progressFixture({startedAt});
    const root = await render();
    mockDispatch.mockClear();
    await press(root, 'Mark Step 3 Complete');
    await pressAlertButton('Complete');
    expect(completeStep).toHaveBeenCalledTimes(1);
    expect(completeStep).toHaveBeenCalledWith({step: 3, startedAt});
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });

  it('sends a null start date when progress has none', async () => {
    mockState.progress = progressFixture({startedAt: undefined});
    const root = await render();
    await press(root, 'Mark Step 3 Complete');
    await pressAlertButton('Complete');
    expect(completeStep).toHaveBeenCalledWith({step: 3, startedAt: null});
  });

  it('keeps a null start date null', async () => {
    mockState.progress = progressFixture({startedAt: null});
    const root = await render();
    await press(root, 'Mark Step 3 Complete');
    await pressAlertButton('Complete');
    expect(completeStep).toHaveBeenCalledWith({step: 3, startedAt: null});
  });

  it('shows a disabled spinner button until the step settles', async () => {
    const pending = deferred();
    mockResults['stepWork/completeStep'] = pending.result;
    const root = await render();
    await press(root, 'Mark Step 3 Complete');
    const {running} = await startAlertButton('Complete');
    expect(hasText(root, 'Mark Step 3 Complete')).toBe(false);
    expect(spinners(root)).toHaveLength(1);
    expect(spinners(root)[0].props.color).toBe('#FFFFFF');
    const button = spinners(root)[0].parent;
    let node = button;
    while (node && node.props.onPress === undefined) {
      node = node.parent;
    }
    expect(node!.props.disabled).toBe(true);
    await act(async () => {
      pending.resolve();
      await running;
    });
    expect(spinners(root)).toHaveLength(0);
    expect(pressableFor(root, 'Mark Step 3 Complete').props.disabled).toBe(
      false,
    );
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });

  it('starts enabled', async () => {
    const root = await render();
    expect(pressableFor(root, 'Mark Step 3 Complete').props.disabled).toBe(
      false,
    );
  });

  it('alerts the error message and clears the spinner when it fails', async () => {
    mockResults['stepWork/completeStep'] = failWith(
      new Error('fake complete failure'),
    );
    const root = await render();
    await press(root, 'Mark Step 3 Complete');
    await pressAlertButton('Complete');
    expect(Alert.alert).toHaveBeenLastCalledWith(
      'Error',
      'fake complete failure',
    );
    expect(spinners(root)).toHaveLength(0);
    expect(hasText(root, 'Mark Step 3 Complete')).toBe(true);
  });

  it('falls back to a generic message when the error has none', async () => {
    mockResults['stepWork/completeStep'] = failWith({});
    const root = await render();
    await press(root, 'Mark Step 3 Complete');
    await pressAlertButton('Complete');
    expect(Alert.alert).toHaveBeenLastCalledWith(
      'Error',
      'Failed to complete step.',
    );
  });

  it('uses the step current when the button was pressed', async () => {
    mockState.progress = progressFixture({currentStep: 7, completedSteps: []});
    const root = await render();
    await press(root, 'Mark Step 7 Complete');
    await pressAlertButton('Complete');
    expect(completeStep).toHaveBeenCalledWith(
      expect.objectContaining({step: 7}),
    );
  });
});

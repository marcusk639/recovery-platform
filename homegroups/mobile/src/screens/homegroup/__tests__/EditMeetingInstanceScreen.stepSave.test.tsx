/**
 * EditMeetingInstanceScreen: saving a step-study meeting also writes the
 * step (1-12) to its meeting template, after the instance update.
 */
import {
  alertCalls,
  failNext,
  getOpLog,
  logger,
  makeInstance,
  mockNavigation,
  mockUnwrap,
  press,
  render,
  saveButton,
  setInstance,
  setUp,
  typeInto,
  updateMeetingInstance,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

const STEP = 'Enter step number (1-12)';
const save = async (tree: {root: any}) => press(saveButton(tree.root));

describe('step study', () => {
  const stepWrites = () => getOpLog().filter(e => e.op === 'set');

  it.each([
    ['4', 4],
    ['1', 1],
    ['12', 12],
    ['1a', 1],
    ['3.', 3],
  ])('saves step %p as %p on the meeting template', async (typed, saved) => {
    setInstance(makeInstance({format: 'step_study', currentStep: 2}));
    const tree = await render();
    await typeInto(tree.root, STEP, typed);
    await save(tree);

    expect(stepWrites()).toEqual([
      {
        op: 'set',
        path: 'meetings/mt1',
        data: {currentStep: saved},
        options: {merge: true},
      },
    ]);
    expect(alertCalls()).toEqual([
      ['Success', 'Meeting instance updated successfully.'],
    ]);
  });

  it('skips the template write for an empty step', async () => {
    setInstance(makeInstance({format: 'step_study', currentStep: 2}));
    const tree = await render();
    await typeInto(tree.root, STEP, '');
    await save(tree);

    expect(stepWrites()).toEqual([]);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it.each([[0], [13]])(
    'skips the template write for a stored step of %p',
    async currentStep => {
      setInstance(makeInstance({format: 'step_study', currentStep}));
      const tree = await render();
      await save(tree);

      expect(stepWrites()).toEqual([]);
    },
  );

  it('skips the template write without a meetingId', async () => {
    setInstance(
      makeInstance({format: 'step_study', currentStep: 5, meetingId: ''}),
    );
    const tree = await render();
    await save(tree);

    expect(stepWrites()).toEqual([]);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('does not write the step when the update fails', async () => {
    setInstance(makeInstance({format: 'step_study', currentStep: 5}));
    mockUnwrap.mockImplementation(() => Promise.reject(new Error('nope')));
    const tree = await render();
    await save(tree);

    expect(stepWrites()).toEqual([]);
  });

  it('alerts the write error and stays when the template write fails', async () => {
    setInstance(makeInstance({format: 'step_study', currentStep: 5}));
    failNext('set', new Error('write denied'), 'meetings/mt1');
    const tree = await render();
    await save(tree);

    expect(updateMeetingInstance).toHaveBeenCalledTimes(1);
    expect(alertCalls()).toEqual([['Error', 'write denied']]);
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'Error updating instance',
      expect.any(Error),
    );
  });
});

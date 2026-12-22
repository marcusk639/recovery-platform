/**
 * stepWorkSlice against the normalized Firebase operation log: the step
 * progress singleton (create vs merge), completing a step (arrayUnion of a
 * record holding a Timestamp), and step notes.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the slice moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
  completeStep,
  loadStepNotes,
  loadStepProgress,
  saveStepNote,
  updateCurrentStep,
} from '../stepWorkSlice';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const NOW_TS = {__ts: NOW};
const DAY = 24 * 60 * 60 * 1000;
const PROGRESS = 'users/u1/stepProgress/current';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'queueMicrotask',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  });
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
});

describe('signed out', () => {
  it.each([
    ['loadStepProgress', () => loadStepProgress(undefined)],
    ['updateCurrentStep', () => updateCurrentStep(2)],
    ['completeStep', () => completeStep({step: 1, startedAt: null})],
    [
      'saveStepNote',
      () => saveStepNote({step: 1, content: 'c', isPrivate: true}),
    ],
    ['loadStepNotes', () => loadStepNotes(undefined)],
  ])('%s refuses without touching Firestore', async (_name, make) => {
    setCurrentUser(null);

    const action = await run(make());

    expect(action.payload).toBe('Not authenticated');
    expect(getOpLog()).toEqual([]);
  });
});

describe('progress', () => {
  it("loadStepProgress reads another user's progress (sponsor view) with defaults", async () => {
    seedDoc('users/s1/stepProgress/current', {completedSteps: [{step: 1}]});

    const action = await run(loadStepProgress('s1'));

    expect(action.payload).toEqual({
      currentStep: 1,
      startedAt: undefined,
      completedSteps: [{step: 1}],
      sponsorId: undefined,
      allowSponsorAccess: false,
    });
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/s1/stepProgress/current'},
    ]);
  });

  it('loadStepProgress returns null for the signed-in user without progress', async () => {
    const action = await run(loadStepProgress(undefined));

    expect(action.payload).toBeNull();
    expect(getOpLog()).toEqual([{op: 'get', path: PROGRESS}]);
  });

  it('updateCurrentStep creates the progress document when it is missing', async () => {
    const action = await run(updateCurrentStep(3));

    expect(action.payload).toBe(3);
    expect(getOpLog()).toEqual([
      {op: 'get', path: PROGRESS},
      {
        op: 'set',
        path: PROGRESS,
        data: {
          currentStep: 3,
          startedAt: NOW_TS,
          completedSteps: [],
          allowSponsorAccess: false,
        },
      },
    ]);
  });

  it('updateCurrentStep merges only the step into existing progress', async () => {
    seedDoc(PROGRESS, {currentStep: 2, completedSteps: [{step: 1}]});

    await run(updateCurrentStep(3));

    expect(getOpLog()).toEqual([
      {op: 'get', path: PROGRESS},
      {
        op: 'set',
        path: PROGRESS,
        data: {currentStep: 3},
        options: {merge: true},
      },
    ]);
  });

  it('completeStep merges the next step, an arrayUnion of the completed record, and a new start', async () => {
    const action = await run(
      completeStep({
        step: 2,
        startedAt: Timestamp.fromMillis(NOW - 3 * DAY - 1000) as any,
      }),
    );

    const completedStep = {step: 2, completedAt: NOW_TS, durationDays: 3};
    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path: PROGRESS,
        data: {
          currentStep: 3,
          completedSteps: {__fv: 'arrayUnion', items: [completedStep]},
          startedAt: NOW_TS,
        },
        options: {merge: true},
      },
    ]);
    expect(action.payload.nextStep).toBe(3);
    expect(action.payload.completedStep.durationDays).toBe(3);
  });

  it('completeStep stays on step 12 and counts zero days without a start', async () => {
    await run(completeStep({step: 12, startedAt: null}));

    const [entry] = getOpLog();
    expect(entry.data).toEqual({
      currentStep: 12,
      completedSteps: {
        __fv: 'arrayUnion',
        items: [{step: 12, completedAt: NOW_TS, durationDays: 0}],
      },
      startedAt: NOW_TS,
    });
  });
});

describe('notes', () => {
  it('saveStepNote merges the note under its step number', async () => {
    const action = await run(
      saveStepNote({step: 4, content: 'inventory', isPrivate: false}),
    );

    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path: 'users/u1/stepNotes/4',
        data: {
          step: 4,
          content: 'inventory',
          isPrivate: false,
          updatedAt: NOW_TS,
        },
        options: {merge: true},
      },
    ]);
    expect(action.payload.step).toBe(4);
  });

  it('loadStepNotes reads the notes collection keyed by step with defaults', async () => {
    seedDoc('users/s1/stepNotes/1', {step: 1, content: 'a', isPrivate: false});
    seedDoc('users/s1/stepNotes/2', {step: 2});

    const action = await run(loadStepNotes('s1'));

    expect(action.payload).toEqual({
      1: {step: 1, content: 'a', updatedAt: undefined, isPrivate: false},
      2: {step: 2, content: '', updatedAt: undefined, isPrivate: true},
    });
    expect(getOpLog()).toEqual([
      {op: 'getDocs', path: 'users/s1/stepNotes', constraints: []},
    ]);
  });
});

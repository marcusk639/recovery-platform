/**
 * Characterization of stepWorkSlice's step-progress thunks at the
 * Firestore boundary: the users/{uid}/stepProgress/current singleton,
 * written data (incl. the arrayUnion sentinel), write options, payloads,
 * state and rejections. Oddities are pinned as they are, with a comment.
 */
import {
  buildStore,
  completeStep,
  docSnapshot,
  failOn,
  fakeTimestamp,
  firebaseCalls,
  loadStepProgress,
  now,
  resetFirebaseFake,
  respondTo,
  signOut,
  updateCurrentStep,
} from './firebaseFakeHarness';

const CURRENT = 'users/user-1/stepProgress/current';

beforeEach(() => {
  jest.clearAllMocks();
  resetFirebaseFake();
});

const stored = {
  currentStep: 3,
  startedAt: fakeTimestamp('2026-03-01T00:00:00Z'),
  completedSteps: [{step: 1}, {step: 2}],
  sponsorId: 'sponsor-1',
  allowSponsorAccess: true,
  extra: 'dropped',
};

async function storeWithProgress() {
  respondTo('get', CURRENT, docSnapshot('current', stored));
  const store = buildStore();
  await store.dispatch(loadStepProgress(undefined));
  firebaseCalls().length = 0;
  return store;
}

describe('loadStepProgress', () => {
  it('reads the signed-in user singleton and maps known fields', async () => {
    respondTo('get', CURRENT, docSnapshot('current', stored));
    const store = buildStore();
    const result: any = await store.dispatch(loadStepProgress(undefined));
    expect(firebaseCalls()).toEqual([{op: 'get', path: CURRENT}]);
    const {extra, ...progress} = stored;
    expect(extra).toBe('dropped');
    expect(result.payload).toEqual(progress);
    expect(store.getState().stepWork).toMatchObject({progress, loading: false});
  });

  it('reads another user (sponsor view) without needing auth', async () => {
    signOut();
    await buildStore().dispatch(loadStepProgress('sponsee-9'));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: 'users/sponsee-9/stepProgress/current'},
    ]);
  });

  it('defaults missing fields', async () => {
    respondTo('get', CURRENT, docSnapshot('current', {}));
    const result: any = await buildStore().dispatch(
      loadStepProgress(undefined),
    );
    expect(result.payload).toEqual({
      currentStep: 1,
      completedSteps: [],
      allowSponsorAccess: false,
    });
    expect(Object.keys(result.payload)).toEqual([
      'currentStep',
      'startedAt',
      'completedSteps',
      'sponsorId',
      'allowSponsorAccess',
    ]);
  });

  it('resolves null for a missing document', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(loadStepProgress(undefined));
    expect(result.payload).toBeNull();
    expect(store.getState().stepWork.progress).toBeNull();
  });

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const store = buildStore();
    const result: any = await store.dispatch(loadStepProgress(undefined));
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
    expect(store.getState().stepWork).toMatchObject({
      loading: false,
      error: 'Not authenticated',
    });
  });

  // ODDITY: no fallback message: an error without one rejects with an
  // undefined payload and leaves state.error undefined (not null).
  it('rejects with the raw message, even when it is missing', async () => {
    failOn('get', CURRENT, new Error('denied'));
    const store = buildStore();
    const result: any = await store.dispatch(loadStepProgress(undefined));
    expect(result.type).toBe('stepWork/loadStepProgress/rejected');
    expect(result.payload).toBe('denied');
    failOn('get', CURRENT, {});
    await store.dispatch(loadStepProgress(undefined));
    expect(store.getState().stepWork.error).toBeUndefined();
  });
});

describe('updateCurrentStep', () => {
  // ODDITY: read-then-write, not a transaction.
  it('creates the singleton when it is missing', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(updateCurrentStep(5));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: CURRENT},
      {
        op: 'set',
        path: CURRENT,
        data: {
          currentStep: 5,
          startedAt: now(),
          completedSteps: [],
          allowSponsorAccess: false,
        },
      },
    ]);
    expect(result.payload).toBe(5);
    // ODDITY: state gets startedAt null while Firestore got now().
    expect(store.getState().stepWork.progress).toEqual({
      currentStep: 5,
      startedAt: null,
      completedSteps: [],
      allowSponsorAccess: false,
    });
  });

  it('merges only currentStep into an existing singleton', async () => {
    const store = await storeWithProgress();
    await store.dispatch(updateCurrentStep(7));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: CURRENT},
      {
        op: 'set',
        path: CURRENT,
        data: {currentStep: 7},
        options: {merge: true},
      },
    ]);
    expect(store.getState().stepWork.progress).toMatchObject({
      currentStep: 7,
      sponsorId: 'sponsor-1',
    });
  });

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const result: any = await buildStore().dispatch(updateCurrentStep(2));
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
  });

  it('rejects on a failed read without writing or toggling loading', async () => {
    failOn('get', CURRENT, new Error('offline'));
    const store = buildStore();
    const result: any = await store.dispatch(updateCurrentStep(2));
    expect(result.type).toBe('stepWork/updateCurrentStep/rejected');
    expect(firebaseCalls()).toEqual([{op: 'get', path: CURRENT}]);
    expect(store.getState().stepWork).toMatchObject({
      loading: false,
      error: 'offline',
      progress: null,
    });
  });
});

describe('completeStep', () => {
  const arg = {step: 3, startedAt: fakeTimestamp('2026-03-01T00:00:00Z')};
  const completed = {step: 3, completedAt: now(), durationDays: 9};

  it('merges the completion (arrayUnion) and resets startedAt, without a read', async () => {
    const result: any = await buildStore().dispatch(completeStep(arg as any));
    expect(firebaseCalls()).toEqual([
      {
        op: 'set',
        path: CURRENT,
        data: {
          currentStep: 4,
          completedSteps: {fieldValue: 'arrayUnion', elements: [completed]},
          startedAt: now(),
        },
        options: {merge: true},
      },
    ]);
    expect(result.payload).toEqual({completedStep: completed, nextStep: 4});
  });

  it('floors duration at 0 days and caps the next step at 12', async () => {
    const store = buildStore();
    const noStart: any = await store.dispatch(
      completeStep({step: 12, startedAt: null}),
    );
    expect(noStart.payload).toEqual({
      completedStep: {step: 12, completedAt: now(), durationDays: 0},
      nextStep: 12,
    });
    const future: any = await store.dispatch(
      completeStep({
        step: 1,
        startedAt: fakeTimestamp('2026-04-01T00:00:00Z') as any,
      }),
    );
    expect(future.payload.completedStep.durationDays).toBe(0);
  });

  it('appends the completion to loaded progress', async () => {
    const store = await storeWithProgress();
    await store.dispatch(completeStep(arg as any));
    expect(store.getState().stepWork.progress).toMatchObject({
      currentStep: 4,
      completedSteps: [{step: 1}, {step: 2}, completed],
      startedAt: stored.startedAt,
    });
  });

  // ODDITY: with no progress loaded the completion is lost from state.
  it('leaves state.progress null when nothing was loaded', async () => {
    const store = buildStore();
    await store.dispatch(completeStep(arg as any));
    expect(store.getState().stepWork).toMatchObject({
      progress: null,
      loading: false,
    });
  });

  it('rejects with the write error and clears loading', async () => {
    failOn('set', CURRENT, new Error('rules'));
    const store = buildStore();
    const result: any = await store.dispatch(completeStep(arg as any));
    expect(result.payload).toBe('rules');
    expect(store.getState().stepWork).toMatchObject({
      loading: false,
      error: 'rules',
    });
    signOut();
    const anon: any = await store.dispatch(completeStep(arg as any));
    expect(anon.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toHaveLength(1);
  });
});

import {
  assertOutsideJobWindow,
  assertStagingTarget,
  TargetFacts,
  targetProblems,
} from '../stagingDisputeEvidence/guards';

const STAGING: TargetFacts = {
  serviceAccountProject: 'regroup-e2e',
  adminProject: 'regroup-e2e',
  webConfigProject: 'regroup-e2e',
  keyProjectNumber: '706803426891',
  bucket: 'regroup-e2e.firebasestorage.app',
  env: {},
};

describe('assertStagingTarget', () => {
  it('accepts a target where every fact names regroup-e2e', () => {
    expect(targetProblems(STAGING)).toEqual([]);
    expect(() => assertStagingTarget(STAGING)).not.toThrow();
  });

  it.each<[string, Partial<TargetFacts>]>([
    ['a production service account', { serviceAccountProject: 'phoenix-cleanhouse' }],
    ['a production Admin app', { adminProject: 'phoenix-cleanhouse' }],
    ['a production web config', { webConfigProject: 'phoenix-cleanhouse' }],
    ["another project's API key", { keyProjectNumber: '123456789' }],
    ['an empty key project', { keyProjectNumber: '' }],
    ['the production bucket', { bucket: 'phoenix-cleanhouse.appspot.com' }],
    ['GCLOUD_PROJECT for production', { env: { GCLOUD_PROJECT: 'phoenix-cleanhouse' } }],
    ['a Firestore emulator host', { env: { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' } }],
    ['an Auth emulator host', { env: { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' } }],
    ['a Storage emulator host', { env: { FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9199' } }],
  ])('refuses %s before anything is created', (_name, change) => {
    const facts = { ...STAGING, ...change };
    expect(targetProblems(facts)).toHaveLength(1);
    expect(() => assertStagingTarget(facts)).toThrow(/not regroup-e2e.*Nothing was created/);
  });

  it('lists every problem at once', () => {
    const facts = {
      ...STAGING,
      serviceAccountProject: 'phoenix-cleanhouse',
      webConfigProject: 'phoenix-cleanhouse',
    };
    expect(targetProblems(facts)).toHaveLength(2);
  });
});

describe('assertOutsideJobWindow', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 18, minute));

  it.each([0, 10, 31, 50, 59])('runs at :%i UTC', (minute) => {
    expect(() => assertOutsideJobWindow(at(minute))).not.toThrow();
  });

  it.each([32, 40, 49])('refuses at :%i UTC, around the hourly :40 job', (minute) => {
    expect(() => assertOutsideJobWindow(at(minute))).toThrow(/runs at :40/);
  });
});

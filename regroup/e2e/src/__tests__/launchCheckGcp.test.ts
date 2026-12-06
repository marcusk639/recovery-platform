import { ApiError, gcloudToken, makeGcp } from '../launchcheck/gcp/api';
import { backupsCheck, ttlCheck } from '../launchcheck/gcp/database';
import {
  deployedFunctionsCheck,
  schedulerCheck,
  type DeployedFunction,
} from '../launchcheck/gcp/functions';
import { gcpGroup } from '../launchcheck/gcp/index';
import { indexesCheck } from '../launchcheck/gcp/indexes';
import { rulesCheck } from '../launchcheck/gcp/rules';
import { execFrom, ok } from './helpers/preflightFixtures';
import { fakeFetch, fakeGcp, PROD, response, STAGING } from './helpers/launchCheckFixtures';

describe('gcloudToken', () => {
  it('uses the signed-in account, else ADC, else says why not', async () => {
    expect(
      await gcloudToken(execFrom({ 'gcloud auth print-access-token': ok('ya29.user\n') })),
    ).toEqual({ token: 'ya29.user' });
    const adcOnly = execFrom({
      'gcloud auth print-access-token': { code: 1, stdout: '', stderr: 'no account' },
      'gcloud auth application-default print-access-token': ok('ya29.adc'),
    });
    expect(await gcloudToken(adcOnly)).toEqual({ token: 'ya29.adc' });
    expect(await gcloudToken(execFrom({ gcloud: { code: 1, stdout: '', stderr: '' } }))).toEqual({
      reason: expect.stringMatching(/not signed in/),
    });
    expect(await gcloudToken(execFrom({}))).toEqual({ reason: 'gcloud is not installed' });
  });

  it('the gcp group skips with that reason when gcloud is not signed in', async () => {
    const group = gcpGroup({
      exec: execFrom({ gcloud: { code: 1, stdout: '', stderr: '' } }),
      fetch: fakeFetch({}),
      spec: PROD,
      repo: { read: () => '', list: () => [] },
      state: {},
    });
    expect(await group.prepare()).toEqual({ skip: expect.stringMatching(/not signed in/) });
  });
});

describe('makeGcp', () => {
  it('sends the token and quota project, follows pages, and raises the API error message', async () => {
    const base = 'https://x.googleapis.com/v1/things';
    const f = fakeFetch({
      [base]: response(200, JSON.stringify({ things: [1, 2], nextPageToken: 'p 2' })),
      [`${base}?pageToken=p%202`]: response(200, JSON.stringify({ things: [3] })),
      'https://x.googleapis.com/v1/denied': response(
        403,
        JSON.stringify({
          error: {
            status: 'PERMISSION_DENIED',
            message: 'caller lacks monitoring.alertPolicies.get',
          },
        }),
      ),
    });
    const gcp = makeGcp(f, 'ya29.secret', 'phoenix-cleanhouse');
    expect(await gcp.list(base, 'things')).toEqual([1, 2, 3]);
    expect(f.requests[0].headers).toMatchObject({
      authorization: 'Bearer ya29.secret',
      'x-goog-user-project': 'phoenix-cleanhouse',
    });
    await expect(gcp.get('https://x.googleapis.com/v1/denied')).rejects.toThrow(
      'HTTP 403 PERMISSION_DENIED: caller lacks monitoring.alertPolicies.get',
    );
  });
});

describe('rules check', () => {
  const releases = {
    releases: [
      { name: 'projects/p/releases/cloud.firestore', rulesetName: 'projects/p/rulesets/fs1' },
      {
        name: 'projects/p/releases/firebase.storage/phoenix-cleanhouse.appspot.com',
        rulesetName: 'projects/p/rulesets/st1',
      },
    ],
  };
  const source = (content: string) => ({ source: { files: [{ name: 'x.rules', content }] } });
  const committed = (f: string) => (f === 'firestore.rules' ? 'FS\n' : 'ST\n');

  it('passes when both deployed rulesets equal the committed files', async () => {
    const gcp = fakeGcp({
      '/releases': releases,
      'rulesets/fs1': source('FS'),
      'rulesets/st1': source('ST'),
    });
    const r = await rulesCheck(gcp, PROD, committed).run();
    expect(r.ok).toBe(true);
  });

  it('fails naming the drifted ruleset and a missing Storage release', async () => {
    const gcp = fakeGcp({
      '/releases': { releases: [releases.releases[0]] },
      'rulesets/fs1': source('FS\nconsole edit'),
    });
    const r = await rulesCheck(gcp, PROD, committed).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/Firestore fs1: first difference at line 2/);
    expect(r.detail).toMatch(/Storage .*no release found/);
    expect(r.detail).toMatch(/deploy:rules/);
  });
});

describe('indexes check', () => {
  const committed = {
    indexes: [
      {
        collectionGroup: 'chat',
        queryScope: 'COLLECTION',
        fields: [
          { fieldPath: 'a', order: 'ASCENDING' },
          { fieldPath: 'b', order: 'ASCENDING' },
        ],
      },
    ],
    fieldOverrides: [
      {
        collectionGroup: 'chat',
        fieldPath: 'senderId',
        indexes: [{ order: 'ASCENDING', queryScope: 'COLLECTION' }],
      },
    ],
  };
  const index = {
    name: 'p/collectionGroups/chat/indexes/1',
    queryScope: 'COLLECTION',
    fields: committed.indexes[0].fields,
    state: 'READY',
  };
  const override = {
    name: 'p/collectionGroups/chat/fields/senderId',
    indexConfig: {
      indexes: [
        {
          queryScope: 'COLLECTION',
          fields: [{ fieldPath: 'senderId', order: 'ASCENDING' }],
          state: 'READY',
        },
      ],
    },
  };

  it('passes on an exact, READY set', async () => {
    const gcp = fakeGcp({
      '/indexes': { indexes: [index] },
      '/fields?filter': { fields: [override] },
    });
    expect(await indexesCheck(gcp, () => committed).run()).toMatchObject({
      ok: true,
      detail: expect.stringMatching(/1 composite.*1 field overrides/),
    });
  });

  it('fails on a live-only index and a missing override', async () => {
    const stray = { ...index, name: 'p/collectionGroups/na-meetings/indexes/2' };
    const gcp = fakeGcp({
      '/indexes': { indexes: [index, stray] },
      '/fields?filter': { fields: [] },
    });
    const r = await indexesCheck(gcp, () => committed).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/index extra \(live only\): na-meetings/);
    expect(r.detail).toMatch(/field override missing: chat.senderId \[COLLECTION\] ASCENDING/);
  });
});

describe('TTL and backups checks', () => {
  const ttl = (state: string) => ({ ttlConfig: { state } });

  it('TTL passes when both are ACTIVE and fails on CREATING or missing', async () => {
    const good = fakeGcp({
      'rateLimits/fields/expireAt': ttl('ACTIVE'),
      'connectRefreshTokens/fields/expireAt': ttl('ACTIVE'),
    });
    expect((await ttlCheck(good).run()).ok).toBe(true);
    const bad = fakeGcp({ 'rateLimits/fields/expireAt': ttl('CREATING') });
    const r = await ttlCheck(bad).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(
      /rateLimits.expireAt CREATING, connectRefreshTokens.expireAt no TTL policy/,
    );
  });

  it('backups pass with protection, PITR and a daily schedule', async () => {
    const gcp = fakeGcp({
      'databases/(default)': {
        deleteProtectionState: 'DELETE_PROTECTION_ENABLED',
        pointInTimeRecoveryEnablement: 'POINT_IN_TIME_RECOVERY_ENABLED',
      },
      '(default)/backupSchedules': {
        backupSchedules: [{ name: 's', retention: '1209600s', dailyRecurrence: {} }],
      },
    });
    expect(await backupsCheck(gcp).run()).toMatchObject({
      ok: true,
      detail: expect.stringMatching(/1209600s/),
    });
  });

  it('backups fail naming each missing protection', async () => {
    const gcp = fakeGcp({
      'databases/(default)': { deleteProtectionState: 'DELETE_PROTECTION_DISABLED' },
      '(default)/backupSchedules': { backupSchedules: [{ name: 's', weeklyRecurrence: {} }] },
    });
    const r = await backupsCheck(gcp).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(
      /delete protection is DELETE_PROTECTION_DISABLED; PITR is unset; no daily backup schedule/,
    );
  });
});

describe('functions and scheduler checks', () => {
  const fn = (name: string, state = 'ACTIVE'): DeployedFunction => ({
    name: `projects/p/locations/us-central1/functions/${name}`,
    state,
    environment: 'GEN_2',
  });

  it('deployed functions pass when they equal ALL_FUNCTIONS, ignoring the web ssr function', async () => {
    const r = await deployedFunctionsCheck(
      async () => [fn('a'), fn('b'), fn('ssr')],
      () => ['a', 'b'],
    ).run();
    expect(r).toMatchObject({
      ok: true,
      detail: expect.stringMatching(/^2 functions deployed and ACTIVE/),
    });
  });

  it('deployed functions fail on missing, extra and not-ACTIVE', async () => {
    const r = await deployedFunctionsCheck(
      async () => [fn('a', 'FAILED'), fn('sendInviteEmails')],
      () => ['a', 'b'],
    ).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(
      /not deployed: b; deployed but not in ALL_FUNCTIONS: sendInviteEmails; not ACTIVE: a FAILED/,
    );
  });

  const job = (fnName: string, state: string) => ({
    name: `projects/p/locations/us-central1/jobs/firebase-schedule-${fnName}-us-central1`,
    state,
  });

  it('scheduler passes when every scheduled export has an ENABLED job', async () => {
    const gcp = fakeGcp({
      '/jobs': { jobs: [job('weeklyTransfers', 'ENABLED'), job('rentCharges', 'ENABLED')] },
    });
    expect((await schedulerCheck(gcp, () => ['rentCharges', 'weeklyTransfers']).run()).ok).toBe(
      true,
    );
  });

  it('scheduler fails on a PAUSED or missing job, and when no export was found', async () => {
    const gcp = fakeGcp({ '/jobs': { jobs: [job('weeklyTransfers', 'PAUSED')] } });
    const r = await schedulerCheck(gcp, () => ['rentCharges', 'weeklyTransfers']).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(
      /rentCharges: no job firebase-schedule-rentCharges-us-central1; weeklyTransfers: job PAUSED/,
    );
    expect((await schedulerCheck(gcp, () => []).run()).ok).toBe(false);
  });

  it('an API error surfaces as the thrown message (runChecks turns it into a FAIL)', async () => {
    const gcp = fakeGcp({
      '/jobs': new ApiError(403, 'HTTP 403 PERMISSION_DENIED: cloudscheduler.jobs.list'),
    });
    await expect(schedulerCheck(gcp, () => ['a']).run()).rejects.toThrow(/PERMISSION_DENIED/);
  });
});

describe('gcp group on staging', () => {
  it('skips the production-only checks (S7, S8, M4, A5) and keeps the rest', async () => {
    const group = gcpGroup({
      exec: execFrom({ 'gcloud auth print-access-token': ok('ya29.t') }),
      fetch: fakeFetch({}),
      spec: STAGING,
      repo: { read: () => '', list: () => [] },
      state: {},
    });
    const prepared = await group.prepare();
    if ('skip' in prepared) throw new Error('signed in, so it must not skip');
    const skipped = [];
    for (const c of prepared.checks) {
      if (/^(S7|S8|M4|A5) /.test(c.name)) skipped.push((await c.run()).skipped);
    }
    expect(skipped).toEqual([true, true, true, true]);
    expect(prepared.secrets).toEqual(['ya29.t']);
    expect(prepared.checks).toHaveLength(14);
  });
});

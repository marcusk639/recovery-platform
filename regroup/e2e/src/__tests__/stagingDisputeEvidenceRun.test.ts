import type { CallResponse } from '../stagingDisputeEvidence/assertions';
import type { TargetFacts } from '../stagingDisputeEvidence/guards';
import type { AdminPort, ClientPort } from '../stagingDisputeEvidence/ports';
import { RunDeps, runDisputeEvidenceCheck } from '../stagingDisputeEvidence/run';

const TARGET: TargetFacts = {
  serviceAccountProject: 'regroup-e2e',
  adminProject: 'regroup-e2e',
  webConfigProject: 'regroup-e2e',
  keyProjectNumber: '706803426891',
  bucket: 'regroup-e2e.firebasestorage.app',
  env: {},
};
const NOW = new Date('2026-12-05T18:05:00.000Z');

const jwt = (aud: string, sub: string) =>
  ['{"alg":"RS256"}', JSON.stringify({ aud, sub }), 'sig']
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.');

/** An in-memory staging: users, docs and objects, with every Admin call recorded. */
function fakeAdmin(failOn: Partial<Record<keyof AdminPort, string>> = {}) {
  const users = new Set<string>();
  const docs = new Map<string, Record<string, unknown>>();
  const objects = new Set<string>();
  const calls: string[] = [];
  const guard = (name: keyof AdminPort) => {
    calls.push(name);
    if (failOn[name]) throw new Error(failOn[name]);
  };
  const admin: AdminPort = {
    createUser: async (uid) => (guard('createUser'), void users.add(uid)),
    setClaims: async () => guard('setClaims'),
    createCustomToken: async (uid) => (guard('createCustomToken'), `custom:${uid}`),
    setDoc: async (path, data) => (guard('setDoc'), void docs.set(path, data)),
    deleteDoc: async (path) => (guard('deleteDoc'), void docs.delete(path)),
    docExists: async (path) => (guard('docExists'), docs.has(path)),
    deleteUser: async (uid) => (guard('deleteUser'), void users.delete(uid)),
    userExists: async (uid) => (guard('userExists'), users.has(uid)),
    deletePrefix: async (prefix) => {
      guard('deletePrefix');
      for (const o of [...objects]) if (o.startsWith(prefix)) objects.delete(o);
    },
    listPrefix: async (prefix) => (
      guard('listPrefix'),
      [...objects].filter((o) => o.startsWith(prefix))
    ),
  };
  return { admin, users, docs, objects, calls };
}

/** A client whose uploads follow storage.rules section 9 as this check exercises it. */
function fakeClient(
  objects: Set<string>,
  callFunction: ClientPort['callFunction'] = async () => ({ httpStatus: 404, body: null }),
  options: { managerRefused?: boolean; signInFails?: boolean } = {},
) {
  const client: ClientPort = {
    async signInWithCustomToken(token) {
      if (options.signInFails) throw new Error('signInWithCustomToken failed (HTTP 400)');
      return jwt('regroup-e2e', token.replace('custom:', ''));
    },
    async upload(idToken, path, contentType, body) {
      const sub = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).sub;
      const staff =
        /-(manager|owner)$/.test(sub) && !(options.managerRefused && /-manager$/.test(sub));
      const ok =
        staff &&
        !objects.has(path) &&
        ['application/pdf', 'image/png'].includes(contentType) &&
        body.length <= 4_500_000 &&
        /\/(lease|communication|other)-[A-Za-z0-9]+\.(pdf|png)$/.test(path) &&
        !path.includes('_submitted/');
      if (!ok) return { status: 403, message: 'Permission denied.' };
      objects.add(path);
      return { status: 200 };
    },
    callFunction,
  };
  return client;
}

function deps(admin: AdminPort, client: ClientPort, overrides: Partial<RunDeps> = {}): RunDeps {
  return {
    target: TARGET,
    admin,
    client,
    now: () => NOW,
    random: (n) => Buffer.alloc(n, 7),
    sleep: async () => undefined,
    log: () => undefined,
    tombstoneWaitMs: 0,
    ...overrides,
  };
}

const deployedCallables: ClientPort['callFunction'] = async (idToken, name, data) => {
  const sub = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).sub as string;
  const d = data as { disputeId?: string; houseId?: string };
  if (sub.endsWith('-peerleader')) {
    return { httpStatus: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'no' } } };
  }
  if (name === 'attachPaymentDisputeEvidence') {
    return { httpStatus: 200, body: { result: { added: true } } };
  }
  const disputeId = `du_e2e_366_${d.houseId!.replace('e2e-366-', '')}`;
  const res: CallResponse = {
    httpStatus: 200,
    body: {
      result: { disputes: [{ disputeId, attached: [{ kind: 'lease', status: 'waiting' }] }] },
    },
  };
  return res;
};

describe('runDisputeEvidenceCheck: refusals before any write', () => {
  it('refuses a target that is not regroup-e2e and touches nothing', async () => {
    const f = fakeAdmin();
    const target = { ...TARGET, serviceAccountProject: 'phoenix-cleanhouse' };
    await expect(
      runDisputeEvidenceCheck(deps(f.admin, fakeClient(f.objects), { target })),
    ).rejects.toThrow(/not regroup-e2e/);
    expect(f.calls).toEqual([]);
  });

  it('refuses to start near the hourly evidence job and touches nothing', async () => {
    const f = fakeAdmin();
    const now = () => new Date('2026-12-05T18:40:00.000Z');
    await expect(
      runDisputeEvidenceCheck(deps(f.admin, fakeClient(f.objects), { now })),
    ).rejects.toThrow(/runs at :40/);
    expect(f.calls).toEqual([]);
  });
});

describe('runDisputeEvidenceCheck: results', () => {
  it('passes every check when the rules and callables behave, then leaves nothing', async () => {
    const f = fakeAdmin();
    const { results } = await runDisputeEvidenceCheck(
      deps(f.admin, fakeClient(f.objects, deployedCallables)),
    );
    expect(results.filter((r) => r.outcome !== 'PASS')).toEqual([]);
    expect(results).toHaveLength(9 + 3 + 1);
    expect(f.users.size + f.docs.size + f.objects.size).toBe(0);
  });

  it('skips the callable checks when they are not deployed', async () => {
    const f = fakeAdmin();
    const { results } = await runDisputeEvidenceCheck(deps(f.admin, fakeClient(f.objects)));
    const callables = results.filter((r) => r.check.startsWith('callable:'));
    expect(callables.map((r) => r.outcome)).toEqual(['SKIPPED', 'SKIPPED', 'SKIPPED']);
    expect(results.some((r) => r.outcome === 'FAIL')).toBe(false);
  });

  it('fails a refused manager upload and skips the callables, which need its file', async () => {
    const f = fakeAdmin();
    const call = jest.fn(deployedCallables);
    const { results } = await runDisputeEvidenceCheck(
      deps(f.admin, fakeClient(f.objects, call, { managerRefused: true })),
    );
    expect(results[0]).toMatchObject({ outcome: 'FAIL', actual: '403 (Permission denied.)' });
    expect(call).not.toHaveBeenCalled();
    expect(
      results.filter((r) => r.check.startsWith('callable:')).every((r) => r.outcome === 'SKIPPED'),
    ).toBe(true);
  });
});

describe('runDisputeEvidenceCheck: cleanup always runs', () => {
  it('cleans up when seeding fails halfway', async () => {
    const f = fakeAdmin({ setDoc: 'Firestore unavailable' });
    const { results } = await runDisputeEvidenceCheck(deps(f.admin, fakeClient(f.objects)));
    expect(results[0]).toMatchObject({ check: 'run stopped early', outcome: 'FAIL' });
    expect(results.at(-1)).toMatchObject({
      check: expect.stringMatching(/^cleanup/),
      outcome: 'PASS',
    });
    expect(f.users.size).toBe(0);
    expect(f.calls).toContain('deleteUser');
  });

  it('cleans up when sign-in fails', async () => {
    const f = fakeAdmin();
    const { results } = await runDisputeEvidenceCheck(
      deps(f.admin, fakeClient(f.objects, undefined, { signInFails: true })),
    );
    expect(results[0].actual).toMatch(/signInWithCustomToken failed/);
    expect(results.at(-1)?.outcome).toBe('PASS');
    expect(f.users.size + f.docs.size).toBe(0);
  });

  it('keeps cleaning after a failed step and reports what was left', async () => {
    const f = fakeAdmin({ deletePrefix: 'bucket unavailable' });
    const { results } = await runDisputeEvidenceCheck(deps(f.admin, fakeClient(f.objects)));
    const cleanup = results.at(-1)!;
    expect(cleanup.outcome).toBe('FAIL');
    expect(cleanup.actual).toMatch(/bucket unavailable/);
    expect(cleanup.actual).toMatch(/left: houses\/e2e-366-/);
    expect(f.users.size + f.docs.size).toBe(0);
  });

  it('deletes the docs house triggers write after the house is deleted', async () => {
    const f = fakeAdmin();
    const realDelete = f.admin.deleteDoc;
    f.admin.deleteDoc = async (path) => {
      await realDelete(path);
      // The house-delete trigger writes a tombstone afterwards.
      if (/^houses\/[^/]+$/.test(path)) f.docs.set(`houseTombstones/${path.slice(7)}`, {});
    };
    const { results } = await runDisputeEvidenceCheck(deps(f.admin, fakeClient(f.objects)));
    expect(results.at(-1)?.outcome).toBe('PASS');
    expect(f.docs.size).toBe(0);
  });
});

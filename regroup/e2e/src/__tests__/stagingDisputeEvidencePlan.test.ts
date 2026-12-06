import {
  buildPlan,
  MAX_EVIDENCE_BYTES,
  PlanTimestamp,
  uploadBody,
} from '../stagingDisputeEvidence/plan';

const NOW = new Date('2026-12-05T18:05:00.000Z');
const BUCKET = 'regroup-e2e.firebasestorage.app';
// Each call returns distinct bytes, so the file names differ as with crypto.randomBytes.
const counter = () => {
  let n = 0;
  return (size: number) => Buffer.alloc(size, ++n);
};
// storage.rules section 9's file name pattern, copied so a drift shows here.
const RULE_NAME = /^(lease|communication|other)-[A-Za-z0-9]{1,64}[.](pdf|jpg|png)$/;

const plan = () => buildPlan(NOW, counter(), BUCKET);
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

describe('buildPlan: ids', () => {
  it('prefixes every id with e2e-366 and the run id', () => {
    const p = plan();
    expect(p.runId).toMatch(/^20261205180500[0-9a-f]{6}$/);
    expect(p.houseId).toBe(`e2e-366-${p.runId}`);
    expect(p.disputeId).toBe(`du_e2e_366_${p.runId}`);
    for (const u of p.users) {
      expect(u.uid.startsWith(`e2e-366-${p.runId}-`)).toBe(true);
      expect(u.email.endsWith('@rats-e2e.com')).toBe(true);
    }
    for (const d of p.docs) expect(d.path).toContain(p.runId);
  });

  it('uses ids the callables accept', () => {
    const p = plan();
    for (const id of [p.houseId, p.disputeId]) expect(id).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  });
});

describe('buildPlan: roles', () => {
  it('gives the manager and the peer leader the same admin claim, told apart only by house-roles', () => {
    const p = plan();
    const claims = (actor: string) => p.users.find((u) => u.actor === actor)!.claims;
    expect(claims('manager')).toEqual({ admin: { [p.houseId]: true } });
    expect(claims('peerLeader')).toEqual({ admin: { [p.houseId]: true } });
    expect(claims('owner')).toEqual({ superAdmin: { [p.houseId]: true } });
    expect(claims('outsider')).toEqual({});
    const tier = (actor: string) => {
      const uid = p.users.find((u) => u.actor === actor)!.uid;
      return p.docs.find((d) => d.path === `house-roles/${p.houseId}_${uid}`)?.data.tier;
    };
    expect(tier('manager')).toBe('manager');
    expect(tier('peerLeader')).toBe('peerLeader');
  });
});

describe('buildPlan: disputes', () => {
  it('seeds a rent dispute of the house still awaiting evidence, answered days from now', () => {
    const p = plan();
    const dispute = p.docs.find((d) => d.path === `paymentDisputes/${p.disputeId}`)!.data;
    expect(dispute).toMatchObject({
      houseId: p.houseId,
      isRent: true,
      evidenceState: 'pending',
      status: 'needs_response',
    });
    expect((dispute.dueBy as PlanTimestamp).ms - NOW.getTime()).toBe(10 * 24 * 3600 * 1000);
    expect((dispute.evidenceWindowStartAt as PlanTimestamp).ms).toBe(NOW.getTime());
  });

  it('seeds a second dispute already submitted, which the rule must refuse', () => {
    const p = plan();
    const closed = p.docs.find((d) => d.path === `paymentDisputes/${p.closedDisputeId}`)!.data;
    expect(closed.evidenceState).toBe('submitted');
  });
});

describe('buildPlan: uploads', () => {
  it('expects 200 only for the manager and the owner with valid files in the pending folder', () => {
    const p = plan();
    const allowed = p.uploads.filter((u) => u.expect === 200);
    expect(allowed.map((u) => u.actor).sort()).toEqual(['manager', 'owner']);
    for (const u of allowed) {
      expect(u.path.startsWith(`houses/${p.houseId}/dispute-evidence/${p.disputeId}/`)).toBe(true);
      expect(fileName(u.path)).toMatch(RULE_NAME);
      expect(u.bytes).toBeLessThanOrEqual(MAX_EVIDENCE_BYTES);
    }
    expect(p.attachPath).toBe(allowed.find((u) => u.actor === 'manager')!.path);
    expect(p.ownerPath).toBe(allowed.find((u) => u.actor === 'owner')!.path);
  });

  it('makes each refused case differ from an allowed one in exactly the guard it tests', () => {
    const p = plan();
    const byName = (name: string) => p.uploads.find((u) => u.name.includes(name))!;
    expect(byName('peer leader').actor).toBe('peerLeader');
    expect(byName('outsider').actor).toBe('outsider');
    expect(byName('overwrite').path).toBe(p.attachPath);
    expect(byName('text/plain').contentType).toBe('text/plain');
    expect(byName('oversize').bytes).toBe(MAX_EVIDENCE_BYTES + 1);
    expect(fileName(byName('bad file name').path)).not.toMatch(RULE_NAME);
    expect(byName('submitted dispute').path).toContain(`/${p.closedDisputeId}/`);
    for (const name of ['peer leader', 'outsider', 'text/plain', 'oversize']) {
      expect(fileName(byName(name).path)).toMatch(RULE_NAME);
    }
    expect(p.uploads.filter((u) => u.expect === 403)).toHaveLength(7);
  });

  it('runs the overwrite after the upload it overwrites', () => {
    const p = plan();
    const first = p.uploads.findIndex((u) => u.path === p.attachPath);
    const overwrite = p.uploads.findIndex((u) => u.name.includes('overwrite'));
    expect(first).toBe(0);
    expect(overwrite).toBeGreaterThan(first);
  });
});

describe('uploadBody', () => {
  it('pads the file to the case size with the right header', () => {
    const p = plan();
    const pdf = uploadBody(p.uploads[0]);
    expect(pdf.length).toBe(p.uploads[0].bytes);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const png = uploadBody(p.uploads.find((u) => u.contentType === 'image/png')!);
    expect(png[1]).toBe(0x50);
    const big = uploadBody(p.uploads.find((u) => u.name.includes('oversize'))!);
    expect(big.length).toBe(MAX_EVIDENCE_BYTES + 1);
  });
});

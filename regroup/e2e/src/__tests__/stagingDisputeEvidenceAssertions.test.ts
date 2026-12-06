import {
  CheckResult,
  exitCode,
  formatTable,
  isNotDeployed,
  judgeAttach,
  judgeList,
  judgeRefusedAttach,
  judgeUpload,
} from '../stagingDisputeEvidence/assertions';
import type { UploadCase } from '../stagingDisputeEvidence/plan';

const allowed: UploadCase = {
  name: 'manager uploads a PDF',
  actor: 'manager',
  path: 'houses/h/dispute-evidence/d/lease-a1.pdf',
  contentType: 'application/pdf',
  bytes: 64,
  expect: 200,
};
const refused: UploadCase = { ...allowed, name: 'peer leader is refused', expect: 403 };
const NOT_DEPLOYED = { httpStatus: 404, body: null };
const denied = { httpStatus: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'no' } } };

describe('judgeUpload', () => {
  it('passes only when the status is the expected one', () => {
    expect(judgeUpload(allowed, { status: 200 }).outcome).toBe('PASS');
    expect(judgeUpload(refused, { status: 403 }).outcome).toBe('PASS');
  });

  it('fails a refused manager upload and keeps the server message', () => {
    const r = judgeUpload(allowed, { status: 403, message: 'Permission denied.' });
    expect(r.outcome).toBe('FAIL');
    expect(r.actual).toBe('403 (Permission denied.)');
  });

  it('fails an upload the rules should refuse but accepted', () => {
    expect(judgeUpload(refused, { status: 200 }).outcome).toBe('FAIL');
  });

  it('fails a server error for either expectation', () => {
    expect(judgeUpload(refused, { status: 500 }).outcome).toBe('FAIL');
    expect(judgeUpload(allowed, { status: 500 }).outcome).toBe('FAIL');
  });
});

describe('isNotDeployed', () => {
  it('reads a bare 404 as a callable that is not deployed', () => {
    expect(isNotDeployed(NOT_DEPLOYED)).toBe(true);
    expect(isNotDeployed({ httpStatus: 404, body: { error: { message: 'Page not found' } } })).toBe(
      true,
    );
  });

  it("never reads a deployed callable's own not-found as not deployed", () => {
    expect(isNotDeployed({ httpStatus: 404, body: { error: { status: 'NOT_FOUND' } } })).toBe(
      false,
    );
  });
});

describe('judgeAttach', () => {
  it('passes when the file was added', () => {
    const r = judgeAttach({ httpStatus: 200, body: { result: { added: true } } });
    expect(r.outcome).toBe('PASS');
  });

  it('fails a replay, a refusal or a server error', () => {
    expect(judgeAttach({ httpStatus: 200, body: { result: { added: false } } }).outcome).toBe(
      'FAIL',
    );
    expect(judgeAttach(denied).outcome).toBe('FAIL');
    expect(judgeAttach({ httpStatus: 500, body: { error: { status: 'INTERNAL' } } }).outcome).toBe(
      'FAIL',
    );
  });

  it('skips when the callable is not deployed', () => {
    expect(judgeAttach(NOT_DEPLOYED).outcome).toBe('SKIPPED');
  });
});

describe('judgeList', () => {
  const listed = (attached: unknown[], disputeId = 'd1') => ({
    httpStatus: 200,
    body: { result: { disputes: [{ disputeId, attached }] } },
  });

  it('passes when the dispute lists the lease as waiting (will be sent)', () => {
    expect(judgeList(listed([{ kind: 'lease', status: 'waiting' }]), 'd1').outcome).toBe('PASS');
  });

  it('fails when the lease is missing, in another state, or the dispute is not listed', () => {
    expect(judgeList(listed([]), 'd1').outcome).toBe('FAIL');
    expect(judgeList(listed([{ kind: 'lease', status: 'notSent' }]), 'd1').outcome).toBe('FAIL');
    expect(judgeList(listed([{ kind: 'other', status: 'waiting' }]), 'd1').outcome).toBe('FAIL');
    const other = judgeList(listed([{ kind: 'lease', status: 'waiting' }], 'd2'), 'd1');
    expect(other.outcome).toBe('FAIL');
    expect(other.actual).toMatch(/^not listed/);
    expect(judgeList(denied, 'd1').outcome).toBe('FAIL');
  });

  it('skips when the callable is not deployed', () => {
    expect(judgeList(NOT_DEPLOYED, 'd1').outcome).toBe('SKIPPED');
  });
});

describe('judgeRefusedAttach', () => {
  it('passes only on permission-denied', () => {
    expect(judgeRefusedAttach(denied).outcome).toBe('PASS');
    expect(judgeRefusedAttach({ httpStatus: 200, body: { result: { added: true } } }).outcome).toBe(
      'FAIL',
    );
    expect(
      judgeRefusedAttach({ httpStatus: 404, body: { error: { status: 'NOT_FOUND' } } }).outcome,
    ).toBe('FAIL');
    expect(judgeRefusedAttach(NOT_DEPLOYED).outcome).toBe('SKIPPED');
  });
});

describe('exitCode and formatTable', () => {
  const row = (outcome: CheckResult['outcome']): CheckResult => ({
    check: `c-${outcome}`,
    expected: 'e',
    actual: 'a',
    outcome,
  });

  it('exits 1 on any FAIL and 0 on PASS and SKIPPED alone', () => {
    expect(exitCode([row('PASS'), row('SKIPPED')])).toBe(0);
    expect(exitCode([row('PASS'), row('FAIL')])).toBe(1);
  });

  it('prints a header and one line per result', () => {
    const lines = formatTable([row('PASS'), row('FAIL')]).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/^RESULT +\| CHECK/);
    expect(lines[3]).toMatch(/^FAIL +\| c-FAIL/);
  });
});

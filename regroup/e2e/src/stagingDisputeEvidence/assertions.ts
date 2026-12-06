import type { UploadCase } from './plan';

export type Outcome = 'PASS' | 'FAIL' | 'SKIPPED';

export interface CheckResult {
  check: string;
  expected: string;
  actual: string;
  outcome: Outcome;
}

export interface UploadResponse {
  status: number;
  /** The server's error message, when the body has one. */
  message?: string;
}

export interface CallResponse {
  httpStatus: number;
  body: unknown;
}

export function judgeUpload(c: UploadCase, res: UploadResponse): CheckResult {
  const detail = res.message ? ` (${res.message})` : '';
  return {
    check: `upload: ${c.name}`,
    expected: String(c.expect),
    actual: `${res.status}${detail}`,
    outcome: res.status === c.expect ? 'PASS' : 'FAIL',
  };
}

interface CallableError {
  status?: unknown;
  message?: unknown;
}

const callableError = (body: unknown): CallableError | undefined =>
  (body as { error?: CallableError } | null)?.error;

const resultOf = (body: unknown): Record<string, unknown> | undefined => {
  const result = (body as { result?: unknown } | null)?.result;
  return result && typeof result === 'object' ? (result as Record<string, unknown>) : undefined;
};

/**
 * A callable that isn't deployed answers 404 from Cloud Functions with no
 * callable error body. A deployed callable's own refusal always carries
 * `error.status` (NOT_FOUND, PERMISSION_DENIED, ...).
 */
export function isNotDeployed(res: CallResponse): boolean {
  return res.httpStatus === 404 && typeof callableError(res.body)?.status !== 'string';
}

export function describeCall(res: CallResponse): string {
  const error = callableError(res.body);
  if (error) return `${res.httpStatus} ${String(error.status)}: ${String(error.message ?? '')}`;
  return `${res.httpStatus} ${JSON.stringify(resultOf(res.body) ?? res.body ?? null)}`;
}

export function skipped(check: string, expected: string, reason: string): CheckResult {
  return { check, expected, actual: reason, outcome: 'SKIPPED' };
}

export function judgeAttach(res: CallResponse): CheckResult {
  const check = 'callable: manager attaches the lease';
  const expected = 'added: true';
  if (isNotDeployed(res))
    return skipped(check, expected, 'attachPaymentDisputeEvidence not deployed');
  const added = res.httpStatus === 200 && resultOf(res.body)?.added === true;
  return { check, expected, actual: describeCall(res), outcome: added ? 'PASS' : 'FAIL' };
}

/** The dispute is listed and the lease is attached as "will be sent" (status waiting). */
export function judgeList(res: CallResponse, disputeId: string): CheckResult {
  const check = 'callable: manager lists the lease as will-be-sent';
  const expected = `${disputeId} lists lease: waiting`;
  if (isNotDeployed(res))
    return skipped(check, expected, 'listPaymentDisputeEvidence not deployed');
  const disputes = resultOf(res.body)?.disputes;
  const listed = Array.isArray(disputes)
    ? (disputes as Array<Record<string, unknown>>).find((d) => d.disputeId === disputeId)
    : undefined;
  const attached = Array.isArray(listed?.attached)
    ? (listed!.attached as Array<Record<string, unknown>>)
    : [];
  const ok =
    res.httpStatus === 200 && attached.some((a) => a.kind === 'lease' && a.status === 'waiting');
  const actual = listed
    ? `listed, attached ${JSON.stringify(attached)}`
    : `not listed: ${describeCall(res)}`;
  return { check, expected, actual, outcome: ok ? 'PASS' : 'FAIL' };
}

export function judgeRefusedAttach(res: CallResponse): CheckResult {
  const check = "callable: peer leader may not attach the owner's file";
  const expected = 'PERMISSION_DENIED';
  if (isNotDeployed(res))
    return skipped(check, expected, 'attachPaymentDisputeEvidence not deployed');
  const status = callableError(res.body)?.status;
  return {
    check,
    expected,
    actual: describeCall(res),
    outcome: status === 'PERMISSION_DENIED' ? 'PASS' : 'FAIL',
  };
}

export function failure(check: string, err: unknown): CheckResult {
  return {
    check,
    expected: 'no error',
    actual: (err as Error)?.message ?? String(err),
    outcome: 'FAIL',
  };
}

export function formatTable(results: readonly CheckResult[]): string {
  const headers = ['RESULT', 'CHECK', 'EXPECTED', 'ACTUAL'];
  const rows = results.map((r) => [r.outcome, r.check, r.expected, r.actual]);
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
  const line = (cells: string[]) =>
    cells
      .map((c, i) => c.padEnd(widths[i]))
      .join(' | ')
      .trimEnd();
  return [line(headers), widths.map((w) => '-'.repeat(w)).join('-+-'), ...rows.map(line)].join(
    '\n',
  );
}

export function exitCode(results: readonly CheckResult[]): 0 | 1 {
  return results.some((r) => r.outcome === 'FAIL') ? 1 : 0;
}

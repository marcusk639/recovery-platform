import { fail, info, pass, type Check } from '../../preflight/checks';
import { RUNBOOK } from '../projects';
import { ApiError, FIRESTORE, type Gcp } from './api';

type Aggregation = { result?: { aggregateFields?: Record<string, { integerValue?: string }> } }[];

/** B1 step 6 (C4b, M7 #287): no guest still carries the old auto-pay flag. */
export function autoPayFlagsCheck(gcp: Gcp): Check {
  return {
    name: 'C4b guests with autoPayEnabled == true: 0',
    async run() {
      const res = await gcp.post<Aggregation>(
        `${FIRESTORE(gcp.project)}/documents:runAggregationQuery`,
        {
          structuredAggregationQuery: {
            structuredQuery: {
              from: [{ collectionId: 'guests' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'autoPayEnabled' },
                  op: 'EQUAL',
                  value: { booleanValue: true },
                },
              },
            },
            aggregations: [{ alias: 'n', count: {} }],
          },
        },
      );
      const raw = res[0]?.result?.aggregateFields?.n?.integerValue;
      if (raw === undefined) return fail('the count query returned no result');
      const n = Number(raw);
      return n === 0
        ? pass('0 guests with autoPayEnabled == true')
        : fail(
            `${n} guests still have autoPayEnabled == true. Clear them (go-live C4b, B1 step 6 in ${RUNBOOK})`,
          );
    },
  };
}

/** config/sales.open (util/salesSwitch.ts): reported, never a verdict; B7 opens it at launch. */
export function salesSwitchCheck(gcp: Gcp): Check {
  return {
    name: 'B7 sales switch config/sales.open',
    async run() {
      let open: unknown;
      try {
        const doc = await gcp.get<{ fields?: { open?: { booleanValue?: boolean } } }>(
          `${FIRESTORE(gcp.project)}/documents/config/sales`,
        );
        open = doc.fields?.open?.booleanValue;
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
        return info('config/sales does not exist: sales are CLOSED (B7 opens them at go-live)');
      }
      return open === true
        ? info('config/sales.open = true: sales are OPEN')
        : info(`config/sales.open = ${String(open)}: sales are CLOSED (B7 opens them at go-live)`);
    },
  };
}

type LogEntry = {
  timestamp?: string;
  jsonPayload?: { message?: string; failed?: number; written?: number };
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Phase 9: the latest weeklyTransfers run (weekly_summaries.done) in the last 8 days had no failures. */
export function weeklyTransfersCheck(gcp: Gcp, now: () => Date = () => new Date()): Check {
  return {
    name: 'P9 last weeklyTransfers run: no failed residents',
    async run() {
      const since = new Date(now().getTime() - 8 * DAY_MS).toISOString();
      const filter =
        `timestamp>="${since}" AND (jsonPayload.message="weekly_summaries.done" OR ` +
        'jsonPayload.message="weekly_summaries.resident_failed")';
      const { entries = [] } = await gcp.post<{ entries?: LogEntry[] }>(
        'https://logging.googleapis.com/v2/entries:list',
        {
          resourceNames: [`projects/${gcp.project}`],
          filter,
          orderBy: 'timestamp desc',
          pageSize: 200,
        },
      );
      const done = entries.find((e) => e.jsonPayload?.message === 'weekly_summaries.done');
      const residentFailed = entries.filter(
        (e) => e.jsonPayload?.message === 'weekly_summaries.resident_failed',
      );
      const fill = `fill the week with npm run weekly:summaries -- --at <time in that week> (Phase 9, ${RUNBOOK})`;
      if (residentFailed.length) {
        return fail(
          `${residentFailed.length} weekly_summaries.resident_failed entries since ${since}; ${fill}`,
        );
      }
      if (!done) {
        return info(
          `no weekly_summaries.done since ${since}: no run yet (or it crashed before finishing; check the ` +
            'firebase-schedule-weeklyTransfers-us-central1 job)',
        );
      }
      const failed = Number(done.jsonPayload?.failed ?? 0);
      return failed > 0
        ? fail(`run at ${done.timestamp} had ${failed} failed residents; ${fill}`)
        : pass(`run at ${done.timestamp}: 0 failed, ${done.jsonPayload?.written ?? '?'} written`);
    },
  };
}

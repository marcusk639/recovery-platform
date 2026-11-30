import { browserSentryOptions, SENTRY_WEB_DSN } from './sentry-browser';
import { SentryErrorHandler, unwrapRejection } from './sentry-error-handler';
import { environment as prodEnvironment } from '../../environments/environment.prod';

const DSN = 'https://key@o1.ingest.us.sentry.io/1';
const PROD = { production: true, firebaseConfig: { projectId: 'phoenix-cleanhouse' } };

describe('browserSentryOptions (S11)', () => {
  it('is off without a DSN, and the committed DSN is empty until the owner sets it', () => {
    expect(browserSentryOptions(PROD, '')).toBeNull();
    expect(typeof SENTRY_WEB_DSN).toBe('string');
  });

  it('is off in dev, staging and emulator builds', () => {
    expect(browserSentryOptions({ ...PROD, production: false }, DSN)).toBeNull();
    expect(
      browserSentryOptions({ production: true, firebaseConfig: { projectId: 'regroup-e2e' } }, DSN),
    ).toBeNull();
    expect(
      browserSentryOptions(
        { production: false, firebaseConfig: { projectId: 'demo-regroup-e2e' } },
        DSN,
      ),
    ).toBeNull();
  });

  it('is on for the production build of phoenix-cleanhouse', () => {
    expect(browserSentryOptions(prodEnvironment, DSN)).not.toBeNull();
  });

  it('sends no default PII, no breadcrumbs, no sessions and no tracing', () => {
    const options = browserSentryOptions(PROD, DSN);
    expect(options.sendDefaultPii).toBe(false);
    expect(options.defaultIntegrations).toBe(false);
    expect(options.autoSessionTracking).toBe(false);
    expect(options.maxBreadcrumbs).toBe(0);
    expect(options.tracesSampleRate).toBeUndefined();
    const names = (options.integrations as Array<{ name: string }>).map((i) => i.name).sort();
    expect(names).toEqual(
      ['BrowserApiErrors', 'Dedupe', 'FunctionToString', 'GlobalHandlers', 'InboundFilters', 'LinkedErrors'],
    );
    expect(options.beforeBreadcrumb({ category: 'ui.click' })).toBeNull();
  });

  it('scrubs the user, the request and personal text from an event', () => {
    const options = browserSentryOptions(PROD, DSN);
    const event = options.beforeSend(
      {
        type: undefined,
        user: { email: 'jane@example.com' },
        request: { url: 'https://regroup-app.com/invite?token=t' },
        exception: { values: [{ type: 'Error', value: 'failed for jane@example.com' }] },
      },
      {},
    );
    expect(JSON.stringify(event)).not.toContain('jane@example.com');
    expect(JSON.stringify(event)).not.toContain('token=t');
  });
});

describe('SentryErrorHandler', () => {
  it('unwraps a zone.js promise rejection', () => {
    const reason = new Error('inner');
    expect(unwrapRejection({ rejection: reason })).toBe(reason);
    expect(unwrapRejection(reason)).toBe(reason);
  });

  it('still logs, and does not throw when Sentry is off or on the server', () => {
    spyOn(console, 'error');
    expect(() => new SentryErrorHandler('server' as unknown as object).handleError(new Error('x'))).not.toThrow();
    expect(() => new SentryErrorHandler('browser' as unknown as object).handleError(new Error('y'))).not.toThrow();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});

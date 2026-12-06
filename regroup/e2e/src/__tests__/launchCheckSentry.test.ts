import { runGroups } from '../launchcheck/groups';
import { MOBILE_PROJECT_ID, scrubberProblems, sentryGroup } from '../launchcheck/sentry';
import { fakeFetch, response } from './helpers/launchCheckFixtures';

const API = 'https://sentry.io/api/0';
const ALL_ON = { dataScrubber: true, dataScrubberDefaults: true, scrubIPAddresses: true };
const json = (body: unknown) => response(200, JSON.stringify(body));

function sentry(projects: { id: string; slug: string }[], details: Record<string, object>) {
  return fakeFetch({
    [`${API}/organizations/`]: json([{ slug: 'regroup' }]),
    [`${API}/organizations/regroup/projects/?per_page=100`]: json(projects),
    ...Object.fromEntries(
      Object.entries(details).map(([slug, d]) => [`${API}/projects/regroup/${slug}/`, json(d)]),
    ),
  });
}

describe('Sentry scrubbers (C10)', () => {
  it('skips the group without SENTRY_READ_TOKEN', async () => {
    const report = await runGroups([sentryGroup({}, fakeFetch({}))]);
    expect(report.results).toEqual([
      expect.objectContaining({ name: '[sentry] all checks', skipped: true }),
    ]);
  });

  it('passes when all three projects have all three settings on, and sends the token only as a header', async () => {
    const f = sentry(
      [
        { id: MOBILE_PROJECT_ID, slug: 'regroup-mobile' },
        { id: '2', slug: 'regroup-web' },
        { id: '3', slug: 'regroup-server' },
      ],
      { 'regroup-mobile': ALL_ON, 'regroup-web': ALL_ON, 'regroup-server': ALL_ON },
    );
    const report = await runGroups([sentryGroup({ SENTRY_READ_TOKEN: 'sntrys_tok' }, f)]);
    expect(report.ok).toBe(true);
    expect(report.results.map((r) => r.detail)).toEqual([
      'regroup/regroup-mobile: all three scrubber settings on',
      'regroup/regroup-web: all three scrubber settings on',
      'regroup/regroup-server: all three scrubber settings on',
    ]);
    expect(
      f.requests.every(
        (r) => r.headers?.authorization === 'Bearer sntrys_tok' && !r.url.includes('sntrys'),
      ),
    ).toBe(true);
  });

  it('fails on a setting off, and on a project not created yet', async () => {
    const f = sentry(
      [
        { id: MOBILE_PROJECT_ID, slug: 'regroup-mobile' },
        { id: '2', slug: 'regroup-web' },
      ],
      {
        'regroup-mobile': { ...ALL_ON, scrubIPAddresses: false },
        'regroup-web': ALL_ON,
      },
    );
    const report = await runGroups([sentryGroup({ SENTRY_READ_TOKEN: 'sntrys_tok' }, f)]);
    expect(report.ok).toBe(false);
    expect(report.results[0].detail).toMatch(/regroup-mobile: Prevent Storing of IP Addresses off/);
    expect(report.results[2].detail).toMatch(/no Sentry project regroup-server: create it/);
  });

  it('fails when the token cannot see the mobile project', async () => {
    const report = await runGroups([
      sentryGroup({ SENTRY_READ_TOKEN: 'sntrys_tok' }, sentry([], {})),
    ]);
    expect(report.results[0]).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/no project with id 4306202/),
    });
  });

  it('names every setting that is off', () => {
    expect(scrubberProblems({})).toEqual([
      'Data Scrubber off',
      'Use Default Scrubbers off',
      'Prevent Storing of IP Addresses off',
    ]);
  });
});

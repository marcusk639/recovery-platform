/**
 * Firebase gives every 2nd-gen function a full vCPU by default. Production's
 * Cloud Run CPU quota is 20 vCPUs per region, so about 20 warm instances
 * across ~105 functions exhausted it: on 2026-12-23 a deploy pushed the
 * project over and googlePlacesProxy returned 503s. index.ts sets
 * cpu: "gcf_gen1" (1st-gen sizing, ~0.17 vCPU at 256 MiB) for every function
 * that doesn't choose its own CPU.
 */
process.env.GCLOUD_PROJECT ??= 'demo-test';

// jest.setup.ts stubs onCall to return the bare handler, which has no
// __endpoint; this suite needs the real definitions.
jest.unmock('firebase-functions/v2/https');
jest.unmock('firebase-functions/logger');

// concurrency is a number only when a function sets one; otherwise Firebase
// leaves an "unset" sentinel object.
type Endpoint = { cpu?: number | string; concurrency?: unknown };
type Exported = Record<string, { __endpoint?: Endpoint } | undefined>;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const functions: Exported = require('../index');

const endpoint = (name: string): Endpoint => {
  const ep = functions[name]?.__endpoint;
  if (!ep) throw new Error(`${name} is not an exported function`);
  return ep;
};

describe('2nd-gen function CPU', () => {
  it.each(['findMeetings', 'checkInToMeeting', 'googlePlacesProxy'])(
    'defaults %s to 1st-gen CPU sizing',
    (name) => {
      expect(endpoint(name).cpu).toBe('gcf_gen1');
    },
  );

  it.each([
    ['createStripeCheckoutSession', 0.5],
    ['joinGroupByInviteCode', 0.5],
    ['stripeWebhook', 1],
  ])("keeps %s's own cpu setting (%s)", (name, cpu) => {
    expect(endpoint(name).cpu).toBe(cpu);
  });

  // Fractional CPU allows only concurrency 1; a function that sets a higher
  // concurrency without its own cpu >= 1 would fail to deploy.
  it('leaves no function with concurrency above 1 on fractional CPU', () => {
    const conflicts = Object.keys(functions).filter((name) => {
      const ep = functions[name]?.__endpoint;
      if (!ep || typeof ep.concurrency !== 'number' || ep.concurrency <= 1) {
        return false;
      }
      return typeof ep.cpu !== 'number' || ep.cpu < 1;
    });
    expect(conflicts).toEqual([]);
  });
});

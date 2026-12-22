/**
 * scripts/e2e/ports.js: the emulators share default ports with Regroup's, so
 * the start command must abort, not warn, when any of them is taken.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { EMULATOR_PORTS, findBusyPorts, portGuardExitCode } = require('../../../scripts/e2e/ports');

describe('EMULATOR_PORTS', () => {
  it('covers every port firebase.e2e.json binds', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const config = require('../../../../firebase.e2e.json');
    const configured = Object.values(config.emulators)
      .map((e: unknown) => (e as { port?: number })?.port)
      .filter((p): p is number => typeof p === 'number');
    expect([...EMULATOR_PORTS].sort()).toEqual(expect.arrayContaining(configured.sort()));
  });
});

describe('findBusyPorts', () => {
  it('returns the listening ports with their owners', () => {
    const owners: Record<number, string> = { 8080: 'java (pid 42, cwd /x/regroup)' };
    const busy = findBusyPorts([8080, 9099], (port: number) => owners[port] ?? null);
    expect(busy).toEqual([{ port: 8080, owner: 'java (pid 42, cwd /x/regroup)' }]);
  });

  it('returns nothing when all ports are free', () => {
    expect(findBusyPorts([8080, 9099], () => null)).toEqual([]);
  });
});

describe('portGuardExitCode', () => {
  it('aborts with 3 when any port is busy', () => {
    expect(portGuardExitCode([{ port: 4000, owner: 'node' }])).toBe(3);
  });

  it('passes with 0 when none is', () => {
    expect(portGuardExitCode([])).toBe(0);
  });
});

/**
 * scripts/e2e/ports.js: the emulators share default ports with Regroup's, so
 * the start command must abort, not warn, when any of them is taken. It fails
 * closed: a listener lsof cannot see (or lsof missing) is still caught by a
 * TCP connect probe.
 */
import * as net from 'net';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ports = require('../../../scripts/e2e/ports');
const { EMULATOR_PORTS, findBusyPorts, portGuardExitCode, describePort, isListening } = ports;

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
  it('returns the listening ports with their owners', async () => {
    const owners: Record<number, string> = { 8080: 'java (pid 42, cwd /x/regroup)' };
    const busy = await findBusyPorts([8080, 9099], async (port: number) => owners[port] ?? null);
    expect(busy).toEqual([{ port: 8080, owner: 'java (pid 42, cwd /x/regroup)' }]);
  });

  it('returns nothing when all ports are free', async () => {
    expect(await findBusyPorts([8080, 9099], async () => null)).toEqual([]);
  });
});

describe('describePort', () => {
  const unavailable = () => {
    throw new Error('lsof unavailable');
  };

  it('names the owner lsof reports', async () => {
    expect(
      await describePort(8080, { lsofOwner: () => 'java (pid 1)', connectable: async () => true }),
    ).toBe('java (pid 1)');
  });

  it('still counts a port busy when lsof sees nothing but a connect succeeds', async () => {
    expect(
      await describePort(8080, { lsofOwner: () => null, connectable: async () => true }),
    ).toMatch(/lsof did not report/);
  });

  it('fails closed when lsof is unavailable and something accepts connections', async () => {
    expect(
      await describePort(8080, { lsofOwner: unavailable, connectable: async () => true }),
    ).toMatch(/lsof unavailable/);
  });

  it('counts a port free only when lsof and the connect probe both find nothing', async () => {
    expect(
      await describePort(8080, { lsofOwner: () => null, connectable: async () => false }),
    ).toBeNull();
    expect(
      await describePort(8080, { lsofOwner: unavailable, connectable: async () => false }),
    ).toBeNull();
  });
});

describe('isListening', () => {
  it('is true for a live 127.0.0.1 listener and false once it closes', async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as net.AddressInfo;
    expect(await isListening(port)).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await isListening(port)).toBe(false);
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

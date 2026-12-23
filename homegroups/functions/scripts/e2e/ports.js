#!/usr/bin/env node
/**
 * Port guard for `npm run e2e:emulators`. Homegroups, Regroup and
 * detox-recovery share the default emulator ports, and other sessions on this
 * machine run them, so a busy port aborts the start (exit 3) instead of
 * warning. It never kills the holder: it names it so you can decide.
 *
 * It fails closed: a port counts as busy when lsof reports a listener OR a TCP
 * connect to 127.0.0.1 succeeds, so a listener lsof cannot see (another user's
 * process, lsof missing or erroring) is still caught.
 *
 *   node scripts/e2e/ports.js   # exit 0 = all free, 3 = something is listening
 */
'use strict';

const { spawnSync } = require('child_process');
const net = require('net');

// firebase.e2e.json's ports, plus the logging port the CLI binds by default.
// Firestore's websocket port (default 9150) is left out: the CLI moves it to a
// free port by itself, and Tor Browser commonly holds 9150 on this machine.
const EMULATOR_PORTS = [4000, 4400, 4500, 5001, 8080, 9099, 9199];
const CONNECT_TIMEOUT_MS = 500;

/** The ports some process listens on, each with a description of its owner. */
async function findBusyPorts(ports, ownerOf) {
  const owners = await Promise.all(ports.map((port) => ownerOf(port)));
  return ports
    .map((port, i) => ({ port, owner: owners[i] }))
    .filter((entry) => entry.owner !== null);
}

function portGuardExitCode(busy) {
  return busy.length > 0 ? 3 : 0;
}

/** True when something accepts a TCP connection on 127.0.0.1:port. */
function isListening(port, timeoutMs = CONNECT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * The owner of a busy port, or null when it is free. lsofOwner returns a
 * description or null, and throws when lsof cannot answer; connectable is the
 * fallback probe that decides whenever lsof sees nothing.
 */
async function describePort(port, { lsofOwner: ownerFromLsof, connectable }) {
  let owner = null;
  let lsofFailed = false;
  try {
    owner = ownerFromLsof(port);
  } catch {
    lsofFailed = true;
  }
  if (owner) return owner;
  if (!(await connectable(port))) return null;
  return lsofFailed
    ? 'an unknown process (lsof unavailable; a connect to 127.0.0.1 succeeded)'
    : 'an unknown process (lsof did not report it; a connect to 127.0.0.1 succeeded)';
}

function lsof(args) {
  const res = spawnSync('lsof', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (res.error) throw res.error; // missing binary
  if (res.status !== 0 && res.status !== 1) throw new Error(`lsof exited ${res.status}`);
  return res.stdout; // status 1 with no output: nothing matched
}

/** "java (pid 123, cwd /path)" for a listening port, or null when lsof sees none. */
function lsofOwner(port) {
  const out = lsof(['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc']);
  const pid = (out.match(/^p(\d+)/m) || [])[1];
  if (!pid) return null;
  const command = (out.match(/^c(.+)$/m) || [])[1] || 'unknown';
  let cwd;
  try {
    cwd = (lsof(['-a', '-p', pid, '-d', 'cwd', '-Fn']).match(/^n(.+)$/m) || [])[1];
  } catch {
    cwd = undefined;
  }
  return `${command} (pid ${pid}${cwd ? `, cwd ${cwd}` : ''})`;
}

async function main() {
  const busy = await findBusyPorts(EMULATOR_PORTS, (port) =>
    describePort(port, { lsofOwner, connectable: isListening }),
  );
  for (const { port, owner } of busy) {
    console.error(`✗ port ${port} is in use by ${owner}`);
  }
  const code = portGuardExitCode(busy);
  if (code !== 0) {
    console.error(
      '✗ Another emulator suite (Regroup, detox-recovery, or a Homegroups one) holds these ports. ' +
        'Stop it first; only one product can run at a time. Nothing was started.',
    );
  } else {
    console.log(`✓ Emulator ports free: ${EMULATOR_PORTS.join(', ')}`);
  }
  process.exit(code);
}

if (require.main === module) main();

module.exports = { EMULATOR_PORTS, findBusyPorts, portGuardExitCode, describePort, isListening };

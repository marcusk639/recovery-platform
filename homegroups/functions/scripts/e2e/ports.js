#!/usr/bin/env node
/**
 * Port guard for `npm run e2e:emulators`. Homegroups, Regroup and
 * detox-recovery share the default emulator ports, and other sessions on this
 * machine run them, so a busy port aborts the start (exit 3) instead of
 * warning. It never kills the holder: it names it so you can decide.
 *
 *   node scripts/e2e/ports.js   # exit 0 = all free, 3 = something is listening
 */
'use strict';

const { execFileSync } = require('child_process');

// firebase.e2e.json's ports, plus the logging port the CLI binds by default.
// Firestore's websocket port (default 9150) is left out: the CLI moves it to a
// free port by itself, and Tor Browser commonly holds 9150 on this machine.
const EMULATOR_PORTS = [4000, 4400, 4500, 5001, 8080, 9099, 9199];

/** The ports some process listens on, each with a description of its owner. */
function findBusyPorts(ports, ownerOf) {
  return ports
    .map((port) => ({ port, owner: ownerOf(port) }))
    .filter((entry) => entry.owner !== null);
}

function portGuardExitCode(busy) {
  return busy.length > 0 ? 3 : 0;
}

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return ''; // lsof exits 1 when nothing matches
  }
}

/** "java (pid 123, cwd /path)" for a listening port, or null when it is free. */
function lsofOwner(port) {
  const out = run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc']);
  const pid = (out.match(/^p(\d+)/m) || [])[1];
  if (!pid) return null;
  const command = (out.match(/^c(.+)$/m) || [])[1] || 'unknown';
  const cwd = (run('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']).match(/^n(.+)$/m) || [])[1];
  return `${command} (pid ${pid}${cwd ? `, cwd ${cwd}` : ''})`;
}

function main() {
  const busy = findBusyPorts(EMULATOR_PORTS, lsofOwner);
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

module.exports = { EMULATOR_PORTS, findBusyPorts, portGuardExitCode };

#!/usr/bin/env node
'use strict';
/**
 * The predeploy of every resource in homegroups/firebase.e2e.json, the
 * emulator-only config. It names no project and skips firebase.json's predeploy
 * build and tests, so `firebase deploy --config firebase.e2e.json` would ship
 * functions and rules to the .firebaserc default, production
 * (recovery-connect-cad4b). The emulators never run predeploy hooks, so this
 * blocks deploys only. Ported from regroup/scripts/refuse-emulator-deploy.js.
 */
const config = process.argv[2] || 'this config';
console.error(
  `[refuse-emulator-deploy] ✗ ${config} is for the emulators only. Deploy blocked. ` +
    'Deploy from homegroups/ with firebase.json and an explicit --project.',
);
process.exit(1);

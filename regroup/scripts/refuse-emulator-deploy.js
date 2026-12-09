#!/usr/bin/env node
'use strict';
/**
 * The predeploy of every resource in the emulator-only configs
 * (firebase.e2e.json, firebase.portal.json, firebase.payments.json). They name
 * no project and skip firebase.json's preflights, so `firebase deploy --config
 * <one of them>` would ship functions and rules to the .firebaserc default,
 * production. The emulators never run predeploy hooks, so this blocks deploys only.
 */
const config = process.argv[2] || 'this config';
console.error(
  `[refuse-emulator-deploy] ✗ ${config} is for the emulators only. Deploy blocked. ` +
    'Deploy functions from regroup/ with firebase.json (`firebase deploy --only functions --project <id>`) ' +
    'and rules from mobile/ (`npm run deploy:rules`).',
);
process.exit(1);

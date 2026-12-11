/**
 * Going back to a screen already in the stack uses popTo (React Navigation 7).
 *
 * v6's navigate() went back to an earlier route of the same name; v7's pushes
 * a duplicate (StackRouter NAVIGATE reuses only the current route). These
 * screens return to an ancestor in their own stack, so they call popTo, which
 * pops back to it (or replaces the current screen if it is absent).
 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.resolve(__dirname, '..', '..');

const SITES: Array<[file: string, ancestor: string, why: string]> = [
  [
    'screens/homegroup/HandoffConfirmationScreen.tsx',
    'GroupTreasury',
    'reached from GroupTreasuryScreen',
  ],
  [
    'screens/homegroup/GroupChatInfoScreen.tsx',
    'GroupOverview',
    'GroupOverview > GroupChat > GroupChatInfo',
  ],
  [
    'screens/profile/SobrietyTrackerScreen.tsx',
    'ProfileMain',
    'ProfileMain is the profile stack root',
  ],
];

it.each(SITES)('%s returns to %s with popTo (%s)', (file, ancestor) => {
  const source = fs.readFileSync(path.join(SRC, file), 'utf8');

  expect(source).not.toMatch(new RegExp(`\\.navigate\\(\\s*'${ancestor}'`));
  expect(source).toMatch(new RegExp(`\\.popTo\\(\\s*'${ancestor}'`));
});

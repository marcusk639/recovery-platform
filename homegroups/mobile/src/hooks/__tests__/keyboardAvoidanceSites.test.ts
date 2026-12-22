/**
 * No KeyboardAvoidingView leaves Android's behavior undefined
 * (RN 0.88 upgrade, Task 10).
 *
 * `behavior={Platform.OS === 'ios' ? 'padding' : undefined}` relied on
 * Android resizing the window for the keyboard, which edge-to-edge stopped:
 * those screens now get their props from useKeyboardAvoidance().
 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.resolve(__dirname, '..', '..');

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });

it('has no KeyboardAvoidingView with an undefined Android behavior', () => {
  const offenders = sourceFiles(SRC)
    .filter(file =>
      /behavior=\{\s*Platform\.OS === 'ios' \? 'padding' : undefined\s*\}/.test(
        fs.readFileSync(file, 'utf8'),
      ),
    )
    .map(file => path.relative(SRC, file))
    .sort();

  expect(offenders).toEqual([]);
});

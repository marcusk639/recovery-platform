/**
 * Every deployed function reports to Sentry because it is defined through
 * util/sentry/{https,scheduler,firestore}.ts (S11). A function defined straight
 * from firebase-functions would be silently unreported, so this fails on one.
 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.resolve(__dirname, '../..');
const TRIGGERS =
  /\b(onCall|onRequest|onSchedule|onDocument(Created|Updated|Written|Deleted)|on\w+Published|onTaskDispatched|onObject\w+|before\w+)\b/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || full === path.join(SRC, 'util/sentry')
        ? []
        : sourceFiles(full);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [full] : [];
  });
}

describe('Sentry wiring', () => {
  const files = sourceFiles(SRC);

  it('finds the function modules (guards against an empty scan)', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('no module defines a trigger from firebase-functions directly', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      const imports = source.matchAll(
        /import\s+(type\s+)?(\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+['"](firebase-functions[^'"]*)['"]/g,
      );
      for (const [, , clause, from] of imports) {
        const namespace = clause.startsWith('*') || !clause.startsWith('{');
        const trigger = TRIGGERS.test(clause);
        // `import * as functions from 'firebase-functions'` is only an offender
        // if it is used for triggers (functions.https.onCall, ...).
        const v1Use =
          namespace && /\.(https|pubsub|firestore|auth|storage|tasks)\.\w+\(/.test(source);
        const v2Namespace =
          namespace && /\/v2\/(https|scheduler|firestore|pubsub|storage|tasks)/.test(from);
        if (trigger || v1Use || v2Namespace) {
          offenders.push(
            `${path.relative(SRC, file)}: ${clause.replace(/\s+/g, ' ')} from ${from}`,
          );
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('init.ts starts reporting, and index.ts loads init.ts first', () => {
    expect(fs.readFileSync(path.join(SRC, 'init.ts'), 'utf8')).toMatch(
      /^initErrorReporting\(\);$/m,
    );
    const index = fs.readFileSync(path.join(SRC, 'index.ts'), 'utf8');
    const firstImport = index.match(/^(import|export) .*$/m)?.[0];
    expect(firstImport).toBe("import './init';");
  });
});

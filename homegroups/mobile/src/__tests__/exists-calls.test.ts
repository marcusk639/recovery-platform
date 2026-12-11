/**
 * From RNFirebase 22, a snapshot's `exists` is a method. Read as a property (`snap.exists`)
 * it is a function, so always truthy: a missing document looks present, with no error
 * (regroup/mobile RG-DR:654; 97 such reads in 30 files before the RN 0.88 upgrade, Task 6).
 * This scans the app source (TypeScript AST) for any `.exists` that is not called.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

const SRC = path.join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      return e.name === '__tests__' ? [] : sourceFiles(p);
    }
    return /\.tsx?$/.test(e.name) && !/\.(test|d)\./.test(e.name) ? [p] : [];
  });
}

function uncalledExists(): string[] {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('.exists')) {
      continue;
    }
    const sf = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'exists') {
        const called =
          ts.isCallExpression(node.parent) && node.parent.expression === node;
        if (!called) {
          const {line} = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          found.push(
            `${path.relative(SRC, file).split(path.sep).join('/')}:${line + 1}`,
          );
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return found;
}

it('calls exists() on every snapshot instead of reading it as a property', () => {
  expect(uncalledExists()).toEqual([]);
});

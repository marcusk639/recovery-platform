/**
 * logException labels must be fixed text (S15, owner 2026-12-02). The label
 * reaches Sentry as the `context` tag, and the scrubber can redact emails and
 * phone numbers but cannot recognise a name. So a label, or an Error built
 * inline as the first argument, may not interpolate or concatenate anything
 * but the step names allowlisted below.
 *
 * LOG_LABEL_SCAN_ROOT points the scan at another copy of the app (used to
 * prove the test fails on a planted bad call); it defaults to this app.
 */
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';

const APP_ROOT = process.env.LOG_LABEL_SCAN_ROOT ?? path.resolve(__dirname, '../../..');

/**
 * Interpolations allowed, per file, as the exact expression text: step names
 * from a fixed set, opaque ids (house ids, as #351's scrubber keeps them),
 * counts, and error codes or names. Never a person's data or an error message.
 */
const ALLOWED_INTERPOLATIONS: Record<string, string[]> = {
  // A step name from submitOrgSetup's own fixed list.
  'src/screens/SetupWizards/submitOrgSetup.ts': ['name'],
  // WebBillingPage: 'pricing' | 'my-account'.
  'src/services/webBilling.ts': ['page'],
  // A URL's host, never its path or query.
  'src/screens/RentPayment/PaymentWebView.tsx': ['host'],
  // Counts only.
  'src/screens/Profile/GuestInvites.tsx': ['unsent.length', 'emails.length'],
  // House id and the Firebase error code.
  'src/screens/HouseSettings/AdminManagement.tsx': [
    'house.id',
    'typeof code === "string" ? code : "unknown"',
  ],
  // House id, invitation role and the Firebase error code.
  'src/services/setup-wizard-invites.ts': ['houseId', 'role', 'errorCode(result.reason)'],
  // House id, the upload stage, and the error's code and class name.
  'src/services/setup-wizard-photos.ts': [
    'houseId',
    'stage',
    "String(code ?? 'unknown')",
    "String(name ?? '')",
  ],
  // House ids, counts and the error's class name.
  'src/services/setup-wizard.ts': [
    'houseIds.join(",")',
    'serverIds',
    'sent.sent',
    'sent.failed',
    'failures.length',
    '(error as Error)?.name',
  ],
};

type Violation = { file: string; line: number; text: string };

const isFixed = (node: ts.Expression, allowed: string[]): boolean => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return true;
  }
  if (ts.isParenthesizedExpression(node)) {
    return isFixed(node.expression, allowed);
  }
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.every((span) => allowed.includes(span.expression.getText()));
  }
  if (ts.isConditionalExpression(node)) {
    return isFixed(node.whenTrue, allowed) && isFixed(node.whenFalse, allowed);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return isFixed(node.left, allowed) && isFixed(node.right, allowed);
  }
  return false;
};

/** Local names bound to logException by imports from util/logging. */
function logExceptionNames(source: ts.SourceFile): Set<string> {
  const names = new Set(['logException']);
  source.statements.forEach((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      return;
    }
    const bindings = statement.importClause?.namedBindings;
    if (/util\/logging$/.test(statement.moduleSpecifier.text) && bindings && ts.isNamedImports(bindings)) {
      bindings.elements
        .filter((e) => (e.propertyName ?? e.name).text === 'logException')
        .forEach((e) => names.add(e.name.text));
    }
  });
  return names;
}

const isLogExceptionCall = (call: ts.CallExpression, names: Set<string>): boolean => {
  const callee = call.expression;
  return (
    (ts.isIdentifier(callee) && names.has(callee.text)) ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'logException')
  );
};

/** The free text a call sends: its label, and the message of an Error built inline. */
function textArguments(call: ts.CallExpression): ts.Expression[] {
  const [error, label] = call.arguments;
  const out: ts.Expression[] = label ? [label] : [];
  if (error && ts.isNewExpression(error) && error.arguments?.[0]) {
    out.push(error.arguments[0]);
  }
  return out;
}

export function scanSource(file: string, text: string): Violation[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = logExceptionNames(source);
  const allowed = ALLOWED_INTERPOLATIONS[file] ?? [];
  const violations: Violation[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isLogExceptionCall(node, names)) {
      for (const arg of textArguments(node)) {
        if (!isFixed(arg, allowed)) {
          const { line } = source.getLineAndCharacterOfPosition(arg.getStart());
          violations.push({ file, line: line + 1, text: arg.getText() });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

function appFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : appFiles(full);
    }
    return /\.(ts|tsx|js)$/.test(entry.name) && !/\.test\.(ts|tsx|js)$/.test(entry.name) ? [full] : [];
  });
}

describe('logException labels', () => {
  it('are fixed text everywhere in the app', () => {
    const files = [...appFiles(path.join(APP_ROOT, 'src')), path.join(APP_ROOT, 'App.tsx')];
    expect(files.length).toBeGreaterThan(100);
    const violations = files.flatMap((file) =>
      scanSource(path.relative(APP_ROOT, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')),
    );
    expect(violations).toEqual([]);
  });

  describe('the scan', () => {
    const scan = (code: string, file = 'src/x.ts') =>
      scanSource(file, `import { logException } from '../util/logging';\n${code}`).length;

    it('accepts literal labels, literal concatenation and a choice of literals', () => {
      expect(scan(`logException(e, 'Failed to save'); logException(e, \`plain\`);`)).toBe(0);
      expect(scan(`logException(new Error('a ' + 'b'));`)).toBe(0);
      expect(scan(`logException(e, ok ? 'a' : 'b');`)).toBe(0);
      expect(scan(`logException(e);`)).toBe(0);
    });

    it('refuses an Error built from another error message', () => {
      expect(scan(`logException(new Error(copy.copyError), 'keepLocalCopy');`)).toBe(1);
      expect(scan(`logException(e, ok ? 'a' : user.email);`)).toBe(1);
    });

    it('refuses a template that interpolates a value', () => {
      expect(scan('logException(e, `Failed for ${guest.firstName}`);')).toBe(1);
      expect(scan('logException(e, `Failed for ${name}`);')).toBe(1);
    });

    it('refuses concatenation and variables', () => {
      expect(scan(`logException(e, 'Failed for ' + user.email);`)).toBe(1);
      expect(scan(`logException(e, label);`)).toBe(1);
      expect(scan(`logException(e, describe(guest));`)).toBe(1);
    });

    it('checks an Error built inline as the first argument', () => {
      expect(scan('logException(new Error(`no guest ${guest.email}`));')).toBe(1);
    });

    it('allows only the listed step names, only in their file', () => {
      const call = 'logException(e, `OrgSetup: ${name} failed`);';
      expect(scan(call, 'src/screens/SetupWizards/submitOrgSetup.ts')).toBe(0);
      expect(scan('logException(e, `OrgSetup: ${guest} failed`);', 'src/screens/SetupWizards/submitOrgSetup.ts')).toBe(1);
    });

    it('follows renamed imports and namespace calls', () => {
      const renamed = `import { logException as log } from '../util/logging';\nlog(e, \`x \${user.email}\`);`;
      expect(scanSource('src/y.ts', renamed)).toHaveLength(1);
      expect(scan('logging.logException(e, `x ${user.email}`);')).toBe(1);
    });
  });
});

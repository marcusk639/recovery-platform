/**
 * Static scan behind logExceptionLabels.test.ts (S15). It parses app code and
 * reports free text that could reach Sentry carrying a person's data:
 *
 * - every Error built in app code (`new Error(…)`, `Error(…)`, `new FooError(…)`):
 *   thrown errors are logged or reported too, and their message is kept;
 * - logException's label, and its error argument when that is not an error
 *   value (a string, an object literal, any other call);
 * - spread arguments to logException, aliases of it, and direct Sentry
 *   capture or scope calls outside src/util/logging.ts.
 *
 * Text is "fixed" when it is a literal, literals joined with +, a choice
 * between fixed texts, or a template whose every interpolation is allowlisted
 * for that file and enclosing function.
 */
import ts from 'typescript';

/** `scope` is the allowlist key that would cover it: `file#enclosing function`. */
export type Violation = { scope: string; line: number; text: string; why: string };

/** Exact interpolation texts allowed, keyed `file#enclosing function`. */
export type Allowlist = Record<string, string[]>;

/**
 * Functions, per file, that build an Error from their first argument. The
 * allowlist trusts their `message` parameter, so every call to one is checked
 * as if it built the Error itself.
 */
export type MessageHelpers = Record<string, string[]>;

const SENTRY_CALLS = new Set([
  'captureException',
  'captureMessage',
  'captureEvent',
  'setTag',
  'setTags',
  'setContext',
  'setExtra',
  'setExtras',
  'setUser',
  'addBreadcrumb',
  'withScope',
]);
const SENTRY_EXEMPT_FILES = new Set(['src/util/logging.ts']);

/**
 * The only files that may import @sentry/react-native. Everywhere else, a
 * destructured or renamed Sentry function would get past the checks below.
 */
export const SENTRY_IMPORT_FILES = new Set([
  'App.tsx',
  'src/util/logging.ts',
  'src/config/sentry.ts',
  'src/config/sentryPrivacy.ts',
  'src/services/operator-setup.ts',
]);

/** Properties that hold text, often a person's: never passed as the error. */
const TEXT_PROPERTIES = new Set([
  'message',
  'name',
  'text',
  'displayName',
  'email',
  'phone',
  'phoneNumber',
  'firstName',
  'lastName',
]);

const scriptKind = (file: string): ts.ScriptKind =>
  file.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : file.endsWith('.ts')
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JSX;

const isErrorCallee = (expr: ts.Expression): boolean =>
  ts.isIdentifier(expr) && /^([A-Z][A-Za-z0-9]*)?Error$/.test(expr.text);

/** Name of the nearest named function around `node`, or `<module>`. */
function enclosingName(node: ts.Node): string {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) {
      return n.name.getText();
    }
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) {
      const holder = n.parent;
      if ((ts.isVariableDeclaration(holder) || ts.isPropertyAssignment(holder)) && holder.name) {
        return holder.name.getText();
      }
    }
  }
  return '<module>';
}

export function scanSource(
  file: string,
  text: string,
  allowlist: Allowlist,
  helpers: MessageHelpers = {},
  /** Collects `key|entry` for every allowlist entry that matched. */
  used: Set<string> = new Set(),
): Violation[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const violations: Violation[] = [];
  const report = (node: ts.Node, why: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    violations.push({ scope: `${file}#${enclosingName(node)}`, line: line + 1, text: node.getText(), why });
  };
  const diagnostics = (source as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? [];
  if (diagnostics.length > 0) {
    violations.push({ scope: file, line: 0, text: '', why: 'file does not parse, so it cannot be scanned' });
    return violations;
  }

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

  const isFixed = (node: ts.Expression, allowed: string[]): boolean => {
    if (allowed.includes(node.getText())) {
      used.add(`${currentKey}|${node.getText()}`);
      return true;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return true;
    }
    // A module constant (UPPER_CASE) holds fixed text by convention.
    if (ts.isIdentifier(node) && /^[A-Z][A-Z0-9_]*$/.test(node.text)) {
      return true;
    }
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      return isFixed(node.left, allowed) && isFixed(node.right, allowed);
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
      return isFixed(node.expression, allowed);
    }
    if (ts.isTemplateExpression(node)) {
      return node.templateSpans.every((span) => isFixed(span.expression, allowed));
    }
    if (ts.isConditionalExpression(node)) {
      return isFixed(node.whenTrue, allowed) && isFixed(node.whenFalse, allowed);
    }
    return (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      isFixed(node.left, allowed) &&
      isFixed(node.right, allowed)
    );
  };

  /** The error argument: an error value, an Error built here, or fixed text. */
  const isSafeErrorArg = (node: ts.Expression, allowed: string[]): boolean => {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isAwaitExpression(node)) {
      return isSafeErrorArg(node.expression, allowed);
    }
    if (ts.isConditionalExpression(node)) {
      return isSafeErrorArg(node.whenTrue, allowed) && isSafeErrorArg(node.whenFalse, allowed);
    }
    if (ts.isPropertyAccessExpression(node)) {
      return !TEXT_PROPERTIES.has(node.name.text);
    }
    if (ts.isIdentifier(node)) {
      return true;
    }
    if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && isErrorCallee(node.expression)) {
      return true; // its message is checked where it is built
    }
    return isFixed(node, allowed);
  };

  const isLogException = (callee: ts.Expression) =>
    (ts.isIdentifier(callee) && names.has(callee.text)) ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'logException');

  const checkCapture = (call: ts.CallExpression, allowed: string[]) => {
    if (call.arguments.some(ts.isSpreadElement)) {
      report(call, 'spread arguments cannot be checked');
      return;
    }
    const [error, label] = call.arguments;
    if (error && !isSafeErrorArg(error, allowed)) {
      report(error, 'error argument is free text');
    }
    if (label && !isFixed(label, allowed)) {
      report(label, 'label is not fixed text');
    }
  };

  let currentKey = '';
  const visit = (node: ts.Node) => {
    currentKey = `${file}#${enclosingName(node)}`;
    const allowed = allowlist[currentKey] ?? [];
    if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && isErrorCallee(node.expression)) {
      // Every argument but an options object ({ cause }) or a list of errors.
      const errorList = (node.expression as ts.Identifier).text === 'AggregateError' ? 1 : 0;
      (node.arguments ?? [])
        .slice(errorList)
        .filter((arg) => !ts.isObjectLiteralExpression(arg) && !ts.isArrayLiteralExpression(arg))
        .filter((arg) => !isFixed(arg, allowed))
        .forEach((arg) => report(arg, 'Error message is not fixed text'));
    }
    const importsSentry =
      (ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text.startsWith('@sentry/')) ||
      (ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        ts.isStringLiteral(node.arguments[0] ?? node) &&
        (node.arguments[0] as ts.StringLiteral).text.startsWith('@sentry/'));
    if (importsSentry && !SENTRY_IMPORT_FILES.has(file)) {
      report(node, 'only the Sentry config and logging modules may import Sentry');
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && (helpers[file] ?? []).includes(callee.text)) {
        const message = node.arguments[0];
        if (message && !isFixed(message, allowed)) {
          report(message, `${callee.text} message is not fixed text`);
        }
      }
      if (isLogException(callee)) {
        checkCapture(node, allowed);
      } else if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === 'Sentry' &&
        SENTRY_CALLS.has(callee.name.text) &&
        !SENTRY_EXEMPT_FILES.has(file)
      ) {
        if (callee.name.text === 'captureMessage') {
          const [message] = node.arguments;
          if (message && !isFixed(message, allowed)) {
            report(message, 'Sentry message is not fixed text');
          }
        } else if (callee.name.text === 'captureException') {
          checkCapture(node, allowed);
        } else {
          report(node, 'Sentry scope calls belong in src/util/logging.ts');
        }
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer && isLogException(node.initializer)) {
      report(node, 'an alias of logException hides its calls from this scan');
    }
    if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression) &&
      node.argumentExpression.text === 'logException'
    ) {
      report(node, "logException['…'] hides its calls from this scan");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

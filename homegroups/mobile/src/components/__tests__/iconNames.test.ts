/**
 * Every icon name the app renders exists in the installed v14 icon packages.
 *
 * React Native 0.88 upgrade, Task 4 (adapted from regroup/mobile's iconNames.test.ts): the icons
 * move from react-native-vector-icons 10 to the per-family @react-native-vector-icons 14
 * packages (MaterialCommunityIcons → material-design-icons, Ionicons → ionicons). An unknown name
 * renders a blank or "?" glyph with only a console warning, so this scans the source (TypeScript
 * AST) instead of trusting the type checker.
 *
 * - Literal names, including both arms of a literal ternary, must exist in that family's v14
 *   glyph map.
 * - Dynamic names come from data elsewhere and are pinned below after review; a new dynamic site
 *   makes this test fail until it is reviewed.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

type Family = 'ion' | 'mdi';

const SRC = path.join(__dirname, '..', '..');
const glyphs = (pkg: string, file: string): Set<string> =>
  new Set(
    Object.keys(require(`@react-native-vector-icons/${pkg}/glyphmaps/${file}`)),
  );
const KNOWN: Record<Family, Set<string>> = {
  ion: glyphs('ionicons', 'Ionicons.json'),
  mdi: glyphs('material-design-icons', 'MaterialDesignIcons.json'),
};

/** Module specifier → family, for the old (v10) and new (v14) imports. */
const FAMILY_BY_MODULE: Array<[RegExp, Family]> = [
  [
    /(react-native-vector-icons\/Ionicons|@react-native-vector-icons\/ionicons(\/static)?)$/,
    'ion',
  ],
  [
    /(react-native-vector-icons\/MaterialCommunityIcons|@react-native-vector-icons\/material-design-icons(\/static)?)$/,
    'mdi',
  ],
];

/**
 * Dynamic name sites (file|expression). Reviewed 2026-12-07: every value each one can take
 * (the icon fields of its data, or the strings its helper returns) is in that family's v14
 * glyph map.
 */
const REVIEWED_DYNAMIC = new Set<string>([
  'components/chat/ChatMediaPickerScreen.tsx|option.icon as MaterialDesignIconsIconName',
  'components/common/ActivityStatusBadge.tsx|config.icon as MaterialDesignIconsIconName',
  'components/groups/PendingAdminRequestsSection.tsx|escalationBadge.icon as MaterialDesignIconsIconName',
  'components/groups/search/SearchInput.tsx|iconName as MaterialDesignIconsIconName',
  'components/moderation/ReportContentModal.tsx|reason.icon as MaterialDesignIconsIconName',
  'components/onboarding/AdminValuePropSlide.tsx|feature.icon as MaterialDesignIconsIconName',
  'components/onboarding/GroupNotFoundModal.tsx|option.icon as MaterialDesignIconsIconName',
  'components/onboarding/GroupPreviewCard.tsx|getActionButtonIcon()',
  'components/onboarding/IntentSelectionSlide.tsx|option.icon as MaterialDesignIconsIconName',
  'components/payments/AdminValuePropModal.tsx|icon as MaterialDesignIconsIconName',
  'components/sobriety/SobrietyMedallion.tsx|medallionConfig.icon as MaterialDesignIconsIconName',
  'screens/homegroup/businessMeetingDetail/AgendaList.tsx|agendaStatusIcon(item.status)',
  'screens/homegroup/GroupResourceLibraryScreen.tsx|iconName as IoniconsIconName',
  'screens/homegroup/groupOverview/AdminActionsSection.tsx|icon',
  'screens/homegroup/groupOverview/NavTile.tsx|icon.name',
  'screens/homegroup/HandoffHistoryScreen.tsx|statusConfig.icon as MaterialDesignIconsIconName',
  'screens/homegroup/MeetingChecklistScreen.tsx|config.icon as MaterialDesignIconsIconName',
  'screens/homegroup/SecretaryToolkitScreen.tsx|tip.icon as MaterialDesignIconsIconName',
  'screens/moderation/ModerationQueueScreen.tsx|getContentTypeIcon(item.contentType) as MaterialDesignIconsIconName',
  'screens/onboarding/AdminValuePropScreen.tsx|icon as MaterialDesignIconsIconName',
  'screens/onboarding/OnboardingSlide.tsx|slide.icon as MaterialDesignIconsIconName',
  // From main's screen splits: each field is typed as its family's glyph-name
  // union, so tsc checks every value it can take.
  'screens/homegroup/groupSearch/FilterModals.tsx|iconName',
  'screens/homegroup/groupTreasury/HandoffAlerts.tsx|props.icon',
  'screens/homegroup/groupTreasury/TreasuryActions.tsx|link.icon',
  'screens/profile/profileScreen/EngagementSections.tsx|props.icon',
  'screens/profile/profileScreen/ResourceLinks.tsx|row.icon',
  'screens/profile/profileScreen/ResourceLinks.tsx|row.chevron',
]);

interface Site {
  file: string;
  family: Family;
  literals: string[] | null;
  expression: string;
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      return e.name === '__tests__' ? [] : sourceFiles(p);
    }
    return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

/** String literals an expression can evaluate to, or null when it depends on data. */
function literalsOf(node: ts.Node | undefined): string[] | null {
  if (!node) {
    return null;
  }
  if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) {
    return literalsOf(node.expression);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [node.text];
  }
  if (ts.isConditionalExpression(node)) {
    const a = literalsOf(node.whenTrue);
    const b = literalsOf(node.whenFalse);
    return a && b ? [...a, ...b] : null;
  }
  return null;
}

function scan(): Site[] {
  const sites: Site[] = [];
  for (const file of sourceFiles(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    if (!/vector-icons/.test(text)) {
      continue;
    }
    const sf = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const rel = path.relative(SRC, file).split(path.sep).join('/');
    const tags: Record<string, Family> = {};
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !st.importClause) {
        continue;
      }
      const mod = (st.moduleSpecifier as ts.StringLiteral).text;
      const family = FAMILY_BY_MODULE.find(([re]) => re.test(mod))?.[1];
      if (!family) {
        continue;
      }
      const clause = st.importClause;
      if (clause.name) {
        tags[clause.name.text] = family;
      }
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        clause.namedBindings.elements.forEach(el => {
          tags[el.name.text] = family;
        });
      }
    }
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const family = tags[node.tagName.getText(sf)];
        const expr = family
          ? node.attributes.properties.find(
              (p): p is ts.JsxAttribute =>
                ts.isJsxAttribute(p) && p.name.getText(sf) === 'name',
            )?.initializer
          : undefined;
        if (family && expr) {
          const inner =
            ts.isJsxExpression(expr) && expr.expression
              ? expr.expression
              : expr;
          sites.push({
            file: rel,
            family,
            literals: literalsOf(expr),
            expression: inner.getText(sf).replace(/\s+/g, ' ').trim(),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return sites;
}

const SITES = scan();

describe('icon names', () => {
  it('finds the icon sites (guards the scanner itself)', () => {
    expect(SITES.length).toBeGreaterThan(100);
    expect(SITES.some(s => s.family === 'ion')).toBe(true);
    expect(SITES.some(s => s.family === 'mdi')).toBe(true);
  });

  it('uses only names that exist in the installed icon packages', () => {
    const unknown = SITES.flatMap(s =>
      (s.literals ?? [])
        .filter(n => !KNOWN[s.family].has(n))
        .map(n => `${s.file}: ${s.family} "${n}"`),
    );
    expect(unknown).toEqual([]);
  });

  it('has reviewed every dynamic icon name', () => {
    const dynamic = SITES.filter(s => s.literals === null).map(
      s => `${s.file}|${s.expression}`,
    );
    expect(dynamic.filter(d => !REVIEWED_DYNAMIC.has(d))).toEqual([]);
    expect([...REVIEWED_DYNAMIC].filter(d => !dynamic.includes(d))).toEqual([]);
  });
});

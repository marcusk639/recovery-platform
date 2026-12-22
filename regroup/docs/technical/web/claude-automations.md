# Claude Code Automations — Regroup Web

This document describes every Claude Code automation configured for this project: what each one does, why it exists, and how to use or extend it.

---

## Overview

| Type       | Name                                | Trigger                                                                   |
| ---------- | ----------------------------------- | ------------------------------------------------------------------------- |
| MCP Server | context7                            | Automatic (on `use context7` in prompts)                                  |
| Skill      | `regroup-web-deploy`                | User types `/regroup-web-deploy`                                          |
| Skill      | `regroup-web-new-firestore-service` | User types `/regroup-web-new-firestore-service EntityName collectionName` |
| Hook       | Block `environment.prod.ts`         | Automatic (PreToolUse on Edit/Write)                                      |
| Hook       | TSLint on edit                      | Automatic (PostToolUse on Edit/Write)                                     |
| Subagent   | `security-reviewer`                 | Claude invokes it, or user asks Claude to run a security review           |

All of it is checked into git, in two places:

- The MCP server, hooks and subagent live in `regroup/web/.mcp.json` and `regroup/web/.claude/`. Claude Code loads these only when a session is started in `regroup/web`; a session started at the repo root or in `regroup/` doesn't get them.
- The two skills live in the repo-root `.claude/skills/` (`regroup-web-deploy/`, `regroup-web-new-firestore-service/`), and each `cd`s into `regroup/web` before it runs anything.

---

## MCP Server: context7

**File**: `regroup/web/.mcp.json`

### What it does

context7 is an MCP (Model Context Protocol) server that fetches live, version-accurate documentation for libraries directly into Claude's context. Instead of Claude answering Angular, Firebase, or RxJS questions from training data (which may reflect a different version), it retrieves the current official docs on demand.

### Why this project needs it

This codebase uses several libraries with version-sensitive APIs:

- **Angular 9** — uses a different module/bootstrap API than Angular 14+; Claude's training data often defaults to newer patterns
- **AngularFire 6** — the v7 API (modular) is completely different from v6; without docs, Claude frequently suggests v7 imports
- **Angular Universal 9** — SSR setup changed significantly in later versions
- **ngx-stripe 9** — the Stripe Elements API changed between major versions

### How to use it

In any Claude conversation, include `use context7` in your prompt or ask about a library by name:

```
How do I set up AngularFireAuth in Angular 9? use context7
```

```
What's the correct way to call AngularFireFunctions.httpsCallable in AngularFire 6? use context7
```

Claude will resolve the library, fetch the relevant docs section, and answer based on the actual current documentation rather than training data.

### Configuration

```json
// .mcp.json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp"]
    }
  }
}
```

The server runs via `npx` on demand — no separate install step needed. Because `regroup/web/.mcp.json` is checked into git, a Claude Code session started in `regroup/web` offers context7 (after the usual project-MCP approval prompt). Sessions started elsewhere in the monorepo use the repo-root `.mcp.json` instead.

---

## Skill: `regroup-web-deploy`

**File**: `.claude/skills/regroup-web-deploy/SKILL.md` (repo root; formerly documented here as `firebase-deploy`)
**Invocation**: user-only (`disable-model-invocation: true`; Claude cannot invoke this on its own)

The authoritative build and deploy commands are in the **Commands** section of `regroup/web/AGENTS.md` (details in `regroup/web/docs/deploy-and-staging.md`). This section only summarizes them.

### What it does

Wraps the web build and deploy as a single command. The real pipeline (`regroup/web/package.json`) is:

```
npm run build   =  build:ssr        (ng build --prod && ng run sapp:server:production)
                 → build:functions  (functions: tsc && npm run build:copy-to-functions)
npm run deploy  =  firebase deploy --only hosting,functions:web:ssr
```

There is no `copy:hosting` step. Both the hosting and functions `predeploy` hooks in `firebase.json` run `scripts/verify-ssr-target.js`, which refuses a bundle built for another project and, with `--identical`, a deploy whose hosted `dist/sapp/browser/index.html` differs from the `ssr` function's copy.

### Why this project needs it

Hosting doesn't upload `index.html`; the `ssr` function serves every page's HTML from its own copy of `dist/`, which `build:copy-to-functions` refreshes. An Angular change therefore needs both the hosting files and the `ssr` function rebuilt and redeployed together. Running just `firebase deploy` without rebuilding ships whatever `dist/` holds, and the predeploy check doesn't test freshness.

### How to use it

```
/regroup-web-deploy                    # full: npm run build, then npm run deploy
/regroup-web-deploy --functions-only   # npm run build, then firebase deploy --only functions:web:ssr
/regroup-web-deploy --hosting-only     # npm run build, then firebase deploy --only hosting
```

Claude asks for confirmation (production project: `phoenix-cleanhouse`) before deploying. Both partial modes still run the full `npm run build`, because the `--identical` predeploy check compares the hosted `index.html` with the `ssr` function's copy. A hosting-only deploy leaves the deployed `ssr` function rendering its previous bundle, so prefer the full deploy for any Angular change.

---

## Skill: `regroup-web-new-firestore-service`

**File**: `.claude/skills/regroup-web-new-firestore-service/SKILL.md` (repo root)
**Invocation**: the user or Claude (the frontmatter doesn't set `disable-model-invocation`)

### What it does

Generates a new Angular service that extends `BaseFirestoreService<T>`, along with a matching entity class and spec file, following the exact pattern used throughout this codebase.

### Why this project needs it

Every data service in this project follows an identical pattern:

```typescript
@Injectable({ providedIn: 'root' })
export class FooService extends BaseFirestoreService<Foo> {
  constructor(protected firestore: AngularFirestore) {
    super(firestore, 'foos');
  }
}
```

Without a skill, each new service requires:

1. Copying an existing service
2. Renaming types and constructor args
3. Creating the entity file extending `BaseEntity`
4. Creating a matching spec file

This skill generates all three files correctly in one step, enforcing the `BaseFirestoreService` pattern and `BaseEntity` extension.

### How to use it

```
/regroup-web-new-firestore-service WeeklyReport weekly-reports
```

```
/regroup-web-new-firestore-service Application applications
```

The first argument is the **PascalCase entity name**. The second is the **Firestore collection name** (usually plural, kebab-case).

Claude will generate:

- `src/app/entities/WeeklyReport.ts` — entity class extending `BaseEntity`
- `src/app/services/weekly-report.service.ts` — service extending `BaseFirestoreService<WeeklyReport>`
- `src/app/services/weekly-report.service.spec.ts` — minimal spec that provides an `AngularFirestore` stub (as `house.service.spec.ts` does); without one, `TestBed.inject` throws `NullInjectorError`. CI only typechecks specs, so a missing provider would not fail CI.

After generation, add domain-specific methods to the service (e.g., custom queries using `getByAttribute`). The `BaseFirestoreService` base provides `get`, `getByAttribute`, `create`, `update`, `delete`, and `add` for free.

### Available base methods (inherited)

```typescript
get(id: string): Promise<T>
getByAttribute(attribute: string, operator: WhereFilterOp, value: any): Promise<T[]>
create(object: T, id?: string): Promise<void>
update(id: string, partial: Partial<T>): Promise<void>
delete(id: string): Promise<void>
add(object: T): Promise<DocumentReference>
```

---

## Hook: Block `environment.prod.ts`

**Files**: `.claude/hooks/block-prod-env.sh`, `.claude/settings.json`
**Trigger**: PreToolUse — fires before every `Edit` or `Write` tool call

### What it does

Intercepts any Claude attempt to edit `src/environments/environment.prod.ts` with the `Edit` or `Write` tool, and exits with code 2 (blocked). A second layer, the `permissions.deny` rule `Edit(/src/environments/environment.prod.ts)` in `.claude/settings.json`, blocks the same edits even if the script cannot run (no `python3`, say). The leading `/` anchors the path to this project, so the rule still holds after the session `cd`s into a subdirectory; a bare `src/...` path does not.

Neither layer covers shell commands. A `Bash` call that writes the file (`sed -i`, `>`) is not an `Edit`/`Write` tool call, so treat this as a guard against accidents, not a security boundary.

### Why this project needs it

`environment.prod.ts` contains the production Firebase project ID, API key, app ID, and analytics measurement ID hardcoded in plain text. An accidental edit (wrong project ID, wrong API key) would silently break authentication, Firestore access, or analytics for all production users. The consequences may not be immediately visible — they surface as auth failures or missing data after a deploy.

Since the file never needs to change during routine development, blocking it entirely is the safest policy.

### Behavior

When Claude tries to edit `environment.prod.ts`:

```
BLOCKED: environment.prod.ts contains production Firebase credentials.
Edit it manually in your editor. Claude should not touch this file.
```

Claude will stop and explain why it cannot make the edit.

### If you need to edit it

Open `src/environments/environment.prod.ts` directly in your code editor. The hook only applies to Claude Code's tool calls — manual edits are not affected.

### Hook script

```bash
# .claude/hooks/block-prod-env.sh
# Claude Code passes the tool call as JSON on stdin; no env var carries it.
FILE=$(python3 -c "
import sys, json
print(json.load(sys.stdin).get('tool_input', {}).get('file_path', ''))
" 2>/dev/null)

if [[ "$FILE" == *"environment.prod.ts"* ]]; then
  echo "BLOCKED: environment.prod.ts contains production Firebase credentials." >&2
  exit 2
fi
```

The message goes to stderr because, on exit 2, stderr is what Claude Code shows Claude. `settings.json` runs the script as `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/block-prod-env.sh"`. A relative `bash .claude/hooks/...` path stops resolving once the session `cd`s elsewhere, and the hook then errors without blocking.

---

## Hook: TSLint on Edit

**Files**: `.claude/hooks/lint-on-edit.sh`, `.claude/settings.json`
**Trigger**: PostToolUse — fires after every `Edit` or `Write` tool call on a `.ts` file

### What it does

Automatically runs TSLint on any TypeScript file that Claude edits, and returns the results to Claude as `additionalContext`. This is informational — it never blocks a write.

### Why this project needs it

This project uses TSLint with Angular-specific codelyzer rules (component class suffix, directive selector naming, contextual lifecycle validation, etc.). Lint issues don't prevent the TypeScript compiler from building, so they accumulate silently. Running lint inline after each edit surfaces issues immediately, while Claude still has the edited file in context to fix them.

### Behavior

After Claude edits `src/app/services/auth/auth-service.service.ts`:

```
--- TSLint: src/app/services/auth/auth-service.service.ts ---
ERROR: src/app/services/auth/auth-service.service.ts[42, 3]: Calls to 'console.log' are not allowed.
```

If there are no issues, the hook produces no output.

### Hook script

```bash
# .claude/hooks/lint-on-edit.sh
FILE=$(python3 -c "
import sys, json
print(json.load(sys.stdin).get('tool_input', {}).get('file_path', ''))
" 2>/dev/null)

if [[ "$FILE" == *.ts ]] && [[ -f "$FILE" ]]; then
  cd "${CLAUDE_PROJECT_DIR:-.}"
  OUT=$(npx tslint --project tsconfig.json "$FILE" 2>&1 | head -40)
  if [[ -n "$OUT" ]]; then
    printf '%s' "--- TSLint: $FILE ---"$'\n'"$OUT" | python3 -c "
import sys, json
print(json.dumps({'hookSpecificOutput': {'hookEventName': 'PostToolUse', 'additionalContext': sys.stdin.read()}}))
"
  fi
fi

exit 0  # informational only
```

Plain stdout from a PostToolUse hook is not shown to Claude, so the results are wrapped in `hookSpecificOutput.additionalContext`.

---

## Subagent: `security-reviewer`

**File**: `.claude/agents/security/security-reviewer.md`
**Model**: claude-opus-4-7
**Invocation**: Claude invokes it autonomously, or you can ask Claude to run a security review

### What it does

A specialized subagent that reviews code for security issues specific to this application's domain: sensitive resident data (SSN, date of birth, sobriety date), Firebase Auth token handling, Stripe payment compliance, Firestore security rules coverage, and Cloud Function authorization patterns.

It uses Opus (the highest-reasoning model) because security analysis requires understanding subtle data-flow patterns across multiple files — not just pattern matching.

### Why this project needs it

This app stores and processes highly sensitive data:

- **SSN** (last 4 digits) and personal identifiers on `User` entities
- **Stripe payment methods** managed through Cloud Functions
- **Firebase Auth** state, plus an email cache in `AuthService.cachedDetails` (typed `{ email?: string }`; it holds no password)
- **Recovery-related health data** (sobriety date, housing status, gender)

A general-purpose code reviewer will catch many bugs, but won't know to check that `cachedDetails` never starts caching a password, or whether callable Cloud Functions re-verify `context.auth.uid` rather than trusting the client-supplied `user` object.

### How to use it

Ask Claude to run a security review after editing sensitive areas:

```
Run a security review on my recent changes to my-account.component.ts
```

```
I just added a new Cloud Function — can you do a security review of functions/src/index.ts?
```

```
Security review the AuthService
```

Claude will spawn the `security-reviewer` subagent, which reads the relevant files, applies the domain-specific checks, and returns findings categorized as CRITICAL / HIGH / MEDIUM / INFO with file:line citations.

### What it checks

| Area              | Specific Checks                                                                       |
| ----------------- | ------------------------------------------------------------------------------------- |
| PII leakage       | SSN, DOB, sobriety date not in `console.log` or `localStorage`                        |
| Auth cache        | `cachedDetails` (email only) not persisted, and no password added to it               |
| Auth listeners    | `onAuthStateChanged` stored in `authSubscription` for cleanup                         |
| Firestore rules   | Every client-writable collection has corresponding security rules                     |
| Stripe compliance | Card data never read back from Stripe Elements into component state                   |
| Cloud Functions   | All callables verify `context.auth` before Firestore/Stripe access                    |
| Client trust      | Functions re-fetch user from Firestore by `context.auth.uid`, not from client payload |

### Sample output

```
CRITICAL — functions/src/index.ts:34 — createOperatorSubscription does not verify context.auth before processing Stripe subscription. An unauthenticated caller could create subscriptions for arbitrary user IDs. Add: if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Auth required');

HIGH — src/app/services/auth/auth-service.service.ts:24 — a change adds a password field to cachedDetails, which holds only the email today. Don't cache credentials; pass the password straight to signInWithEmailAndPassword.

MEDIUM — src/app/components/accounts/my-account/my-account.component.ts:89 — user.ssn is included in a template binding. Verify this value is masked (last-4 display only) and not logged anywhere in the component's error handlers.

INFO — The new `weekly-reports` collection written by WeeklyReportService has no match block in regroup/mobile/firebase/firestore.rules. Add a rule there before shipping the write.

Summary: 1 CRITICAL, 1 HIGH, 1 MEDIUM, 1 INFO
```

---

## File Structure

```
recovery-platform/                         # monorepo root
├── .claude/skills/
│   ├── regroup-web-deploy/SKILL.md        # /regroup-web-deploy skill
│   └── regroup-web-new-firestore-service/SKILL.md  # /regroup-web-new-firestore-service skill
└── regroup/
    ├── docs/technical/web/
    │   └── claude-automations.md          # This file
    └── web/                               # start the session here for the items below
        ├── .mcp.json                      # context7 MCP server
        └── .claude/
            ├── settings.json              # Hook registrations + permissions.deny
            ├── hooks/
            │   ├── block-prod-env.sh      # PreToolUse: block environment.prod.ts
            │   └── lint-on-edit.sh        # PostToolUse: TSLint on .ts edits
            └── agents/
                └── security/
                    └── security-reviewer.md   # Security review subagent
```

---

## Extending These Automations

### Adding a new hook

1. Create a script in `.claude/hooks/<name>.sh`. Read the tool call from stdin, which is JSON with `tool_name` and `tool_input` (e.g. `tool_input.file_path`). Claude Code sets no `TOOL_INPUT` or `CLAUDE_TOOL_INPUT` env var.
2. Add it to `.claude/settings.json` under the appropriate event (`PreToolUse` or `PostToolUse`). Invoke it as `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/<name>.sh"`, not by a relative path.
3. Use `exit 2` with a message on stderr to block, and `exit 0` to allow. To show Claude output from a PostToolUse hook, print `{"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": "..."}}`. Plain stdout is not shown to Claude.
4. To stop Claude editing a specific file, prefer a `permissions.deny` rule such as `Edit(/path/from/project/root)`, which also covers `Write`. Use a hook only when the check needs logic.

### Adding a new skill

1. Create `.claude/skills/regroup-web-<name>/SKILL.md` at the repo root (where the existing web skills live) with YAML frontmatter, and start it with the same "`cd` into `regroup/web`" unit note
2. Set `disable-model-invocation: true` for user-only skills (deploy, send, destructive ops)
3. Set `user-invocable: false` for Claude-only skills (background knowledge, conventions)
4. Omit both for skills either party can invoke

### Adding a new subagent

1. Create `.claude/agents/<category>/<name>.md`
2. Set `model` to match the reasoning requirement (Haiku for fast/cheap, Sonnet for coding, Opus for deep analysis)
3. Be explicit in the agent prompt about what file paths and patterns to look for — vague agents produce vague results

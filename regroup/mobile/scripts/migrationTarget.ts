/**
 * Target-project checks shared by the live migrations (migrate-admin.ts,
 * migrate-full.ts), which write with the Admin SDK and so bypass the rules.
 *
 * - The project is named on the command line (--project=<id>) and printed;
 *   nothing falls back to whatever the key file or the environment points at.
 * - The service-account key must belong to that project.
 * - A live run on production asks for the project id to be typed, --yes or not.
 *
 * Tests: migrationTarget.test.js.
 */

export const PRODUCTION_PROJECT = 'phoenix-cleanhouse';

const PROJECT_ID = /^[a-z][a-z0-9-]{4,29}$/;

export interface SplitArgs {
  projectId: string;
  positional: string[];
  flags: string[];
}

/** Separates --project=<id> from the other arguments; throws without exactly one valid id. */
export function splitArgs(args: string[]): SplitArgs {
  const projectArgs = args.filter((a) => a === '--project' || a.startsWith('--project='));
  const projectId = projectArgs.length === 1 ? projectArgs[0].slice('--project='.length) : '';
  if (projectArgs.length !== 1 || !PROJECT_ID.test(projectId)) {
    throw new Error(
      'Name the Firebase project once, as --project=<id> (e.g. --project=regroup-e2e or ' +
        `--project=${PRODUCTION_PROJECT}). Nothing runs without it.`,
    );
  }
  const rest = args.filter((a) => !projectArgs.includes(a));
  return {
    projectId,
    positional: rest.filter((a) => !a.startsWith('--')),
    flags: rest.filter((a) => a.startsWith('--')),
  };
}

/** Throws unless the service-account key is for the named project. */
export function checkServiceAccountProject(
  serviceAccount: { project_id?: string } | null | undefined,
  projectId: string,
): void {
  const keyProject = serviceAccount?.project_id;
  if (keyProject !== projectId) {
    throw new Error(
      `The credentials are for ${keyProject || 'no named project'}, not --project=${projectId}. ` +
        'Use the key for the project you named.',
    );
  }
}

export interface ConfirmOptions {
  /** --yes: skips the prompt, except on production. */
  yes: boolean;
  ask: (question: string) => Promise<string>;
  /** What a non-production run types to proceed (default "yes"). */
  word?: string;
}

/** True when the live run may proceed. Production always types its own id. */
export async function confirmLiveRun(projectId: string, options: ConfirmOptions): Promise<boolean> {
  if (projectId === PRODUCTION_PROJECT) {
    const answer = await options.ask(
      `This writes to PRODUCTION (${PRODUCTION_PROJECT}). Type the project id to proceed: `,
    );
    return answer.trim() === PRODUCTION_PROJECT;
  }
  if (options.yes) return true;
  const word = options.word || 'yes';
  const answer = await options.ask(`Type "${word}" to write to ${projectId}: `);
  return answer.trim() === word;
}

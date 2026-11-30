import { ParamMap } from '@angular/router';

/** The plan /signup reads from its query string (SignupComponent). */
const PLAN_PARAMS = ['houseType', 'tier', 'period'];

/**
 * The query that takes an account back to /signup with its plan (AA-07):
 * /signup's "Sign In" sends these to /login with next=signup, and /login
 * returns them after sign-in. Only the plan and from=app pass, so nothing else
 * in the URL travels (next included). next is never a redirect target:
 * LoginComponent honours only the values in LOGIN_RETURN_TARGETS, and
 * navigates to a fixed route for each.
 */
export function signupReturnParams(params: ParamMap | null | undefined): { [key: string]: string } {
  const out: { [key: string]: string } = {};
  if (!params) {
    return out;
  }
  for (const key of PLAN_PARAMS) {
    const value = params.get(key);
    if (value) {
      out[key] = value;
    }
  }
  if (params.get('from') === 'app') {
    out.from = 'app';
  }
  return out;
}

/**
 * Wraps a builder of [queryParams] so a template getter returns the same
 * object until the route's ParamMap changes. Angular reads the getter every
 * change-detection cycle, and a new object each time makes RouterLink rebuild
 * its URL tree each time.
 */
export function cachedByParamMap<T>(
  build: (params: ParamMap | null | undefined) => T,
): (params: ParamMap | null | undefined) => T {
  let built = false;
  let lastParams: ParamMap | null | undefined;
  let last: T;
  return (params) => {
    if (!built || params !== lastParams) {
      last = build(params);
      lastParams = params;
      built = true;
    }
    return last;
  };
}

/**
 * The one allowlist of /login's `next` (exact match, nothing else honoured, so
 * an absolute URL, `//host` or a path is refused and sign-in goes to
 * my-account):
 * - `signup` (AA-07): back to /signup with the plan and from=app.
 * - `delete-account`: back to /delete-account, which sends signed-out
 *   visitors here (the Play Console delete-account URL). Nothing else travels.
 */
const LOGIN_RETURN_TARGETS: {
  [next: string]: (params: ParamMap) => { commands: string[]; queryParams?: { [key: string]: string } };
} = {
  signup: (params) => ({ commands: ['/signup'], queryParams: signupReturnParams(params) }),
  'delete-account': () => ({ commands: ['/delete-account'] }),
};

/** Where sign-in returns to for this query, or null for the default (my-account). */
export function loginReturnTarget(
  params: ParamMap | null | undefined,
): { commands: string[]; queryParams?: { [key: string]: string } } | null {
  const next = params?.get('next');
  if (!next || !Object.prototype.hasOwnProperty.call(LOGIN_RETURN_TARGETS, next)) {
    return null;
  }
  return LOGIN_RETURN_TARGETS[next](params);
}

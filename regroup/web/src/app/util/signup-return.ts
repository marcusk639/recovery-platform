import { ParamMap } from '@angular/router';

/** The plan /signup reads from its query string (SignupComponent). */
const PLAN_PARAMS = ['houseType', 'tier', 'period'];

/**
 * The query that takes an account back to /signup with its plan (AA-07):
 * /signup's "Sign In" sends these to /login with next=signup, and /login
 * returns them after sign-in. Only the plan and from=app pass, so nothing else
 * in the URL travels (next included). next is never a redirect target:
 * LoginComponent honours only next=signup, and navigates to a fixed /signup.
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

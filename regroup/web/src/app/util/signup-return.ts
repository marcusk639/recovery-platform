import { ParamMap } from '@angular/router';

/** The plan /signup reads from its query string (SignupComponent). */
const PLAN_PARAMS = ['houseType', 'tier', 'period'];

/**
 * The query that takes an account back to /signup with its plan (AA-07):
 * /signup's "Sign In" sends these to /login with next=signup, and /login
 * returns them after sign-in. Only the plan and from=app pass, so nothing else
 * in the URL travels and next can't point anywhere but /signup.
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

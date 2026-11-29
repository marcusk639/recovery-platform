import { convertToParamMap } from '@angular/router';
import { cachedByParamMap, signupReturnParams } from './signup-return';

describe('signupReturnParams', () => {
  it('is empty for no params', () => {
    expect(signupReturnParams(null)).toEqual({});
    expect(signupReturnParams(undefined)).toEqual({});
    expect(signupReturnParams(convertToParamMap({}))).toEqual({});
  });

  it('keeps the plan and from=app, and drops everything else', () => {
    const params = convertToParamMap({
      houseType: 'oxford',
      tier: 'pro',
      period: 'year',
      from: 'app',
      next: 'signup',
      email: 'op@example.com',
    });
    expect(signupReturnParams(params)).toEqual({ houseType: 'oxford', tier: 'pro', period: 'year', from: 'app' });
  });

  it('drops a from value other than app', () => {
    expect(signupReturnParams(convertToParamMap({ from: 'web', tier: 'pro' }))).toEqual({ tier: 'pro' });
  });

  it('drops empty plan values', () => {
    expect(signupReturnParams(convertToParamMap({ houseType: '', tier: 'pro' }))).toEqual({ tier: 'pro' });
  });
});

// The [queryParams] getters run every change-detection cycle; a new object each
// time makes RouterLink rebuild its URL tree every cycle.
describe('cachedByParamMap', () => {
  it('returns the same object until the params change', () => {
    const get = cachedByParamMap(signupReturnParams);
    const a = convertToParamMap({ tier: 'pro' });
    const first = get(a);
    expect(get(a)).toBe(first);
    const b = convertToParamMap({ tier: 'starter' });
    expect(get(b)).not.toBe(first);
    expect(get(b)).toEqual({ tier: 'starter' });
  });
});

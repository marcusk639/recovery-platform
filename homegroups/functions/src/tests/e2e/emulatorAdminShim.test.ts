/**
 * scripts/e2e/emulator-admin-shim.js: under the functions emulator,
 * `admin.firestore` is `firestore.bind(admin)`, which loses FieldValue and
 * Timestamp. The shim makes bound functions keep the original's properties.
 */
describe('emulator-admin-shim', () => {
  const originalBind = Function.prototype.bind;
  beforeAll(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../../../scripts/e2e/emulator-admin-shim');
  });
  afterAll(() => {
    // eslint-disable-next-line no-extend-native
    Function.prototype.bind = originalBind;
  });

  it("keeps a namespace function's statics on its bound copy", () => {
    const firestore = Object.assign(
      function firestore(this: { name: string }) {
        return this.name;
      },
      { FieldValue: { serverTimestamp: () => 'ts' } },
    );
    const bound = firestore.bind({ name: 'admin' }) as typeof firestore;
    expect(bound.FieldValue.serverTimestamp()).toBe('ts');
    expect(bound()).toBe('admin');
  });

  it('leaves ordinary bound functions as they were', () => {
    const add = (a: number, b: number) => a + b;
    const addOne = add.bind(null, 1);
    expect(addOne(2)).toBe(3);
    expect(Object.keys(addOne)).toEqual([]);
  });

  it("never overwrites a bound function's own name or length", () => {
    function named(a: number) {
      return a;
    }
    const bound = named.bind(null);
    expect(bound.name).toBe('bound named');
    expect(bound.length).toBe(1);
  });
});

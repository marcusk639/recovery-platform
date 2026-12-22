/**
 * Wraps a jest.mock("firebase-functions/v1") factory's object so the
 * triggers' `functionsV1.runWith({ secrets })` (utils/v1Functions.ts)
 * returns the same mocked builders the test already defines.
 */
export function withRunWith<T extends object>(v1: T): T & { runWith: () => T } {
  return Object.assign(v1, { runWith: () => v1 });
}

/**
 * Every callable calls getFirestore() at request time, which throws
 * "The default Firebase app does not exist" unless loading the deployed
 * entry point has already initialized the default app.
 */
describe('recovery-api entry point', () => {
  it('initializes the default Firebase app when the functions load', async () => {
    let appNames: string[] = [];
    await jest.isolateModulesAsync(async () => {
      await import('./index');
      const { getApps } = await import('firebase-admin/app');
      appNames = getApps().map((app) => app.name);
    });

    expect(appNames).toContain('[DEFAULT]');
  });
});

/**
 * The portal's build of localFiles (M6): the portal picker's "local copy" is a
 * blob URL, released once used; nothing else is touched, and saving a file is
 * never offered there.
 */
import { discardLocalFile, saveFileToDevice } from '../localFiles.web';

describe('localFiles (portal build)', () => {
  const revoke = jest.fn();
  const original = (URL as any).revokeObjectURL;
  beforeEach(() => {
    revoke.mockReset();
    (URL as any).revokeObjectURL = revoke;
  });
  afterAll(() => {
    (URL as any).revokeObjectURL = original;
  });

  it('releases a blob URL', async () => {
    await discardLocalFile('blob:https://portal.example/1234');
    expect(revoke).toHaveBeenCalledWith('blob:https://portal.example/1234');
  });

  it('leaves anything else alone', async () => {
    await discardLocalFile('file:///mock/caches/lease.pdf');
    await discardLocalFile(undefined);
    expect(revoke).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    revoke.mockImplementation(() => {
      throw new Error('nope');
    });
    await expect(discardLocalFile('blob:x')).resolves.toBeUndefined();
  });

  it('refuses to save a file', async () => {
    await expect(
      saveFileToDevice({ path: '/x.pdf', fileName: 'x.pdf', mimeType: 'application/pdf' }),
    ).rejects.toThrow('not available');
  });
});

/**
 * Local file helpers (M2, M6): a generated PDF is saved where the user picks
 * (the system "Save as"), and app-made local copies of residents' files are
 * deleted once used.
 */
import { saveDocuments, errorCodes } from '@react-native-documents/picker';
import { unlink } from '@dr.pogodin/react-native-fs';
import { discardLocalFile, saveFileToDevice } from '../localFiles';

const mockSave = saveDocuments as jest.Mock;
const mockUnlink = unlink as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('saveFileToDevice', () => {
  it('opens the save dialog for the file as a file:// uri with its name and type', async () => {
    const saved = await saveFileToDevice({
      path: '/data/files/Documents/compliance_g1_2026-10-05.pdf',
      fileName: 'Compliance report 2026-10-05.pdf',
      mimeType: 'application/pdf',
    });
    expect(saved).toBe(true);
    expect(mockSave).toHaveBeenCalledWith({
      sourceUris: ['file:///data/files/Documents/compliance_g1_2026-10-05.pdf'],
      fileName: 'Compliance report 2026-10-05.pdf',
      mimeType: 'application/pdf',
      copy: true,
    });
  });

  it('escapes every character a uri reserves in the file name', async () => {
    await saveFileToDevice({ path: '/data/Doc s/a#b?.pdf', fileName: 'x.pdf', mimeType: 'application/pdf' });
    expect(mockSave.mock.calls[0][0].sourceUris).toEqual(['file:///data/Doc%20s/a%23b%3F.pdf']);
  });

  it('returns false when the user cancels the dialog', async () => {
    mockSave.mockRejectedValueOnce(
      Object.assign(new Error('canceled'), { code: errorCodes.OPERATION_CANCELED }),
    );
    await expect(
      saveFileToDevice({ path: '/x.pdf', fileName: 'x.pdf', mimeType: 'application/pdf' }),
    ).resolves.toBe(false);
  });

  it('fails when the file could not be written', async () => {
    mockSave.mockResolvedValueOnce([{ uri: 'content://x', name: null, error: 'write failed' }]);
    await expect(
      saveFileToDevice({ path: '/x.pdf', fileName: 'x.pdf', mimeType: 'application/pdf' }),
    ).rejects.toThrow('Could not save the file.');
  });
});

describe('discardLocalFile', () => {
  it('deletes the file, from a path or a file:// uri', async () => {
    await discardLocalFile('/mock/caches/lease.pdf');
    await discardLocalFile('file:///mock/caches/id%20card.jpg');
    expect(mockUnlink).toHaveBeenNthCalledWith(1, '/mock/caches/lease.pdf');
    expect(mockUnlink).toHaveBeenNthCalledWith(2, '/mock/caches/id card.jpg');
  });

  // Cycle-1 review: decodeURI left %23 (#), %2C (,) and the like encoded, so a
  // file named "lease#2, signed.pdf" was never deleted.
  it('decodes every escaped character of a file:// uri', async () => {
    await discardLocalFile('file:///mock/caches/lease%232%2C%20signed%3F.pdf');
    expect(mockUnlink).toHaveBeenCalledWith('/mock/caches/lease#2, signed?.pdf');
  });

  it('does nothing without a path', async () => {
    await discardLocalFile(undefined);
    await discardLocalFile('');
    expect(mockUnlink).not.toHaveBeenCalled();
  });

  it('never throws: cleanup is best effort', async () => {
    mockUnlink.mockRejectedValueOnce(new Error('File does not exist'));
    await expect(discardLocalFile('/gone.pdf')).resolves.toBeUndefined();
  });
});

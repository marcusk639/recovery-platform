/**
 * pickLocalFile wraps @react-native-documents/picker (which replaced the
 * deprecated react-native-document-picker in the RN 0.88 upgrade). It keeps
 * the old behaviour of both callers (ChatMediaPickerScreen,
 * AddGroupResourceScreen): any file type, a local copy in the caches
 * directory, the original URI when the copy fails, and cancel as "nothing
 * picked" rather than an error.
 */
import {errorCodes, keepLocalCopy, pick} from '@react-native-documents/picker';
import {pickLocalFile} from '../pickLocalFile';

const picked = {
  uri: 'content://docs/42',
  name: 'minutes.pdf',
  size: 2048,
  type: 'application/pdf',
};

beforeEach(() => {
  jest.clearAllMocks();
});

it('picks any file type and returns its local cache copy', async () => {
  (pick as jest.Mock).mockResolvedValueOnce([picked]);

  const file = await pickLocalFile();

  expect(pick).toHaveBeenCalledWith({type: ['*/*']});
  expect(keepLocalCopy).toHaveBeenCalledWith({
    files: [{uri: 'content://docs/42', fileName: 'minutes.pdf'}],
    destination: 'cachesDirectory',
  });
  expect(file).toEqual({
    uri: 'file:///mock/caches/minutes.pdf',
    name: 'minutes.pdf',
    size: 2048,
    type: 'application/pdf',
  });
});

it('falls back to the picked URI when the local copy fails', async () => {
  (pick as jest.Mock).mockResolvedValueOnce([picked]);
  (keepLocalCopy as jest.Mock).mockResolvedValueOnce([
    {status: 'error', sourceUri: picked.uri, copyError: 'denied'},
  ]);

  const file = await pickLocalFile();

  expect(file?.uri).toBe('content://docs/42');
});

it('names an unnamed file "file"', async () => {
  (pick as jest.Mock).mockResolvedValueOnce([{...picked, name: null}]);

  const file = await pickLocalFile();

  expect(file?.name).toBe('file');
  expect(keepLocalCopy).toHaveBeenCalledWith(
    expect.objectContaining({files: [{uri: picked.uri, fileName: 'file'}]}),
  );
});

it('returns null when the user cancels', async () => {
  (pick as jest.Mock).mockRejectedValueOnce(
    Object.assign(new Error('cancelled'), {
      code: errorCodes.OPERATION_CANCELED,
    }),
  );

  await expect(pickLocalFile()).resolves.toBeNull();
  expect(keepLocalCopy).not.toHaveBeenCalled();
});

it('rethrows any other picker error', async () => {
  (pick as jest.Mock).mockRejectedValueOnce(new Error('boom'));

  await expect(pickLocalFile()).rejects.toThrow('boom');
});

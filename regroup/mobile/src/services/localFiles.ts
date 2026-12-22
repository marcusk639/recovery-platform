import { errorCodes, isErrorWithCode, saveDocuments } from '@react-native-documents/picker';
import { unlink } from '@dr.pogodin/react-native-fs';

/**
 * Files the app writes to the device on its own: generated reports, and the
 * picker's local copies of files a user uploads (often a resident's documents
 * or a resident list). Neither may be left behind once used.
 */

export interface SaveFileOptions {
  /** Absolute local path of the file to save. */
  path: string;
  /** Suggested name in the dialog (Android; iOS uses the source file's name). */
  fileName: string;
  mimeType: string;
}

/**
 * Opens the system "Save as" dialog for a local file, so the user keeps a real
 * copy where they choose (Downloads, Drive, Files). React Native's Share sends
 * no file on Android (its `url` is iOS only). Resolves true once saved, false
 * if the user cancelled. The source stays where it is (copy), for the caller
 * to delete.
 */
export async function saveFileToDevice(options: SaveFileOptions): Promise<boolean> {
  try {
    const [result] = await saveDocuments({
      sourceUris: [`file://${options.path.split('/').map(encodeURIComponent).join('/')}`],
      fileName: options.fileName,
      mimeType: options.mimeType,
      copy: true,
    });
    // The native message can name the file: never show or log it.
    if (result?.error) throw new Error('Could not save the file.');
    return true;
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return false;
    throw error;
  }
}

/**
 * Deletes a local file the app made, from a path or a file:// uri. Best effort
 * and silent: a file already gone is the goal, and the native error message
 * holds the path, which can carry a person's file name.
 */
export async function discardLocalFile(pathOrUri: string | null | undefined): Promise<void> {
  if (!pathOrUri) return;
  try {
    // The picker's local uri is percent-encoded per segment ("lease%232.pdf"),
    // and the file system wants the real name: decode every escape, not only
    // the ones decodeURI handles.
    const path = pathOrUri.startsWith('file://')
      ? decodeURIComponent(pathOrUri.slice('file://'.length))
      : pathOrUri;
    await unlink(path);
  } catch {
    // Best effort; see above.
  }
}

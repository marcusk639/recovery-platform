import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  types,
} from '@react-native-documents/picker';

export interface PickedFile {
  /** A local copy in the caches directory, or the picked URI if the copy failed. */
  uri: string;
  name: string;
  size: number | null;
  type: string | null;
}

/**
 * Lets the user pick one file of any type and keeps a local copy of it
 * (the old react-native-document-picker's `copyTo: 'cachesDirectory'`).
 * Resolves null when the user cancels; rethrows any other picker error.
 */
export async function pickLocalFile(): Promise<PickedFile | null> {
  try {
    const [file] = await pick({type: [types.allFiles]});
    const name = file.name || 'file';
    const [copy] = await keepLocalCopy({
      files: [{uri: file.uri, fileName: name}],
      destination: 'cachesDirectory',
    });
    return {
      uri: copy.status === 'success' ? copy.localUri : file.uri,
      name,
      size: file.size ?? null,
      type: file.type ?? null,
    };
  } catch (error) {
    if (
      isErrorWithCode(error) &&
      error.code === errorCodes.OPERATION_CANCELED
    ) {
      return null;
    }
    throw error;
  }
}

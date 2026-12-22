/**
 * The portal's build of services/localFiles (its bundler resolves `.web.ts`
 * first; Metro never loads this file on iOS or Android). The portal has no
 * device file system: its document picker (portal src/adapter/document-picker)
 * hands back the browser's blob URL as the "local copy", so discarding one
 * releases that URL. Saving a generated file is the phone's export (GuestHome,
 * which the portal does not mount); the portal prints its own compliance export.
 */
import type { SaveFileOptions } from './localFiles';

export type { SaveFileOptions };

export async function saveFileToDevice(_options: SaveFileOptions): Promise<boolean> {
  throw new Error('Saving a file is not available here.');
}

export async function discardLocalFile(pathOrUri: string | null | undefined): Promise<void> {
  if (!pathOrUri || !pathOrUri.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(pathOrUri);
  } catch {
    // Best effort, as on the phone.
  }
}

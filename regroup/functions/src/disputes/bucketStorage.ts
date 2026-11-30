/**
 * Reads a staff-attached dispute file from the default Storage bucket, for
 * gatherEvidence (evidenceSources.ts checks the path first). Created lazily,
 * so modules that never read a file never touch Storage.
 */
import * as admin from 'firebase-admin';
import type { StorageReader } from './evidenceSources';

export const bucketStorage = (): StorageReader => ({
  async read(path: string) {
    const file = admin.storage().bucket().file(path);
    const [[data], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
    return {
      data,
      contentType:
        typeof meta.contentType === 'string' ? meta.contentType : 'application/octet-stream',
      name: path.split('/').pop() ?? 'evidence',
    };
  },
});

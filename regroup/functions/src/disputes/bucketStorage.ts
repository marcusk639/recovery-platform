/**
 * Reads a staff-attached dispute file from the default Storage bucket, for
 * gatherEvidence (evidenceSources.ts checks the path first); null for a file
 * that is not there. Created lazily,
 * so modules that never read a file never touch Storage.
 */
import * as admin from 'firebase-admin';
import type { StorageReader } from './evidenceSources';

const isNotFound = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === 404;

export const bucketStorage = (): StorageReader => ({
  async read(path: string) {
    const file = admin.storage().bucket().file(path);
    try {
      const [[data], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
      return {
        data,
        contentType:
          typeof meta.contentType === 'string' ? meta.contentType : 'application/octet-stream',
      };
    } catch (err) {
      // Gone (or never uploaded): the caller marks it and answers without it.
      if (isNotFound(err)) return null;
      throw err;
    }
  },
});

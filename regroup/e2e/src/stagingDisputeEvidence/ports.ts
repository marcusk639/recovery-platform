import type { CallResponse, UploadResponse } from './assertions';

/** Admin SDK work, as the service account: seeding and cleanup only. */
export interface AdminPort {
  createUser(uid: string, email: string): Promise<void>;
  setClaims(uid: string, claims: Record<string, unknown>): Promise<void>;
  createCustomToken(uid: string): Promise<string>;
  setDoc(path: string, data: Record<string, unknown>): Promise<void>;
  deleteDoc(path: string): Promise<void>;
  docExists(path: string): Promise<boolean>;
  /** Resolves when the account is gone, including when it never existed. */
  deleteUser(uid: string): Promise<void>;
  userExists(uid: string): Promise<boolean>;
  deletePrefix(prefix: string): Promise<void>;
  listPrefix(prefix: string): Promise<string[]>;
}

/** What a signed-in client does, over the public REST endpoints. */
export interface ClientPort {
  signInWithCustomToken(customToken: string): Promise<string>;
  upload(idToken: string, path: string, contentType: string, body: Buffer): Promise<UploadResponse>;
  callFunction(idToken: string, name: string, data: unknown): Promise<CallResponse>;
}

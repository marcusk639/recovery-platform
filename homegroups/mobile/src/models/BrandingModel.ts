import {doc, getDoc, getFirestore} from '@react-native-firebase/firestore';
import type {BrandingDocument} from '../types/schema';

/**
 * Branding model — Firestore data access for `branding/{brandingId}`.
 * Slices must not call Firestore directly. Errors propagate unchanged.
 */
export class BrandingModel {
  /**
   * The branding document whatever its status (a stored `id` field wins
   * over the doc id), or null if missing.
   */
  static async getById(brandingId: string): Promise<BrandingDocument | null> {
    const snap = await getDoc(doc(getFirestore(), 'branding', brandingId));
    if (!snap.exists()) {
      return null;
    }
    return {id: snap.id, ...snap.data()} as BrandingDocument;
  }
}

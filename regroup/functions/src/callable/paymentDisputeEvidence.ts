import { HttpsError, onCall } from '../util/sentry/https';
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { parseInput } from '../validation';
import { assertHouseMoneyStaff } from '../util/houseAuth';
import { refuseDemoAccount } from '../util/demoAccount';
import { supportAddress } from '../util/supportAddress';
import { isInStaffFolder } from '../disputes/evidenceSources';
import {
  MAX_STAFF_EVIDENCE_BYTES,
  MAX_STAFF_FILES,
  STAFF_EVIDENCE_KINDS,
  STAFF_EVIDENCE_TYPES,
  acceptsStaffFiles,
  awaitsStaffEvidence,
  isEvidenceFileName,
  storedEntries,
  summarize,
} from '../disputes/staffEvidence';

/**
 * House money staff (owner or manager) and the files they attach to a rent
 * dispute so Regroup's answer can include them (disputes design §3, §6 step 3,
 * PR 3b). The app uploads a file into the dispute's own Storage folder
 * (`houses/{houseId}/dispute-evidence/{disputeId}/`, storage.rules section 9)
 * and then calls attachPaymentDisputeEvidence, which appends
 * `{ storagePath, kind }` to `paymentDisputes/{id}.staffEvidence`; the hourly
 * evidence job uploads it to Stripe and sends it with the answer
 * (disputes/evidenceSources.ts). listPaymentDisputeEvidence is staff's read of
 * the server-only records: kinds and states only.
 *
 * Not entitlement-gated, like every payments path (.claude/rules/
 * regroup-paywall.md): a lapsed operator must still be able to defend a
 * resident's rent payment. Logs carry ids and kinds only, never a path or
 * file name.
 */

const ID = /^[A-Za-z0-9_-]{1,128}$/;
type Data = Record<string, unknown>;

const staffMessage = "Only the house's owner or a manager can add evidence to a dispute.";

async function assertStaff(uid: string, houseId: string, notFound: string): Promise<void> {
  const house = await admin.firestore().collection('houses').doc(houseId).get();
  if (!house.exists) throw new HttpsError('not-found', notFound);
  await assertHouseMoneyStaff(uid, houseId, house.data() ?? {}, staffMessage);
}

const listSchema = z.object({ houseId: z.string().regex(ID) });

export const listPaymentDisputeEvidence = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
  const { houseId } = parseInput(listSchema, request.data);
  await assertStaff(request.auth.uid, houseId, 'House not found');
  const snap = await admin
    .firestore()
    .collection('paymentDisputes')
    .where('houseId', '==', houseId)
    .where('evidenceState', '==', 'pending')
    .limit(50)
    .get();
  return {
    disputes: snap.docs
      .filter((d) => awaitsStaffEvidence(d.data() ?? {}))
      .map((d) => summarize(d.id, d.data() ?? {}, Date.now())),
  };
});

const attachSchema = z.object({
  disputeId: z.string().regex(ID),
  storagePath: z.string().min(1).max(512),
  kind: z.enum(STAFF_EVIDENCE_KINDS as [string, ...string[]]),
});

const refused = (reason: string, message: string) =>
  new HttpsError('failed-precondition', message, { reason });

function notAwaiting(): HttpsError {
  const supportEmail = supportAddress();
  return new HttpsError(
    'failed-precondition',
    "This dispute isn't waiting for evidence any more (it was answered or closed). " +
      `Contact Regroup support at ${supportEmail}.`,
    { reason: 'not-awaiting-evidence', supportEmail },
  );
}

/** The object's size and type, read from Storage: never what the client says. */
async function objectFacts(path: string): Promise<{ size: number; contentType: string }> {
  try {
    const [meta] = await admin.storage().bucket().file(path).getMetadata();
    return { size: Number(meta.size), contentType: String(meta.contentType ?? '') };
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 404) {
      throw new HttpsError('not-found', "The uploaded file wasn't found. Upload it again.");
    }
    throw err;
  }
}

/** Refuses an entry the answer couldn't carry; null when it may be appended. */
function limitRefusal(record: Data, kind: string, size: number): HttpsError | null {
  const raw = Array.isArray(record.staffEvidence) ? record.staffEvidence : [];
  const entries = storedEntries(record);
  if (raw.length >= MAX_STAFF_FILES) {
    return refused('too-many', 'This dispute already has as many files as Regroup can send.');
  }
  if (entries.some((e) => e.kind === kind)) {
    return refused(
      'kind-attached',
      'A file of this kind is already attached. Each kind can be attached once.',
    );
  }
  const total = entries.reduce((sum, e) => sum + e.sizeBytes, 0);
  if (total + size > MAX_STAFF_EVIDENCE_BYTES) {
    return refused(
      'too-large',
      'Together the files would be over the 4.5 MB the card networks accept. Attach a smaller file.',
    );
  }
  return null;
}

export const attachPaymentDisputeEvidence = onCall(async (request) => {
  refuseDemoAccount(request.auth);
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
  const uid = request.auth.uid;
  const input = parseInput(attachSchema, request.data);

  const db = admin.firestore();
  const ref = db.collection('paymentDisputes').doc(input.disputeId);
  const first = (await ref.get()).data() ?? null;
  const houseId = typeof first?.houseId === 'string' && first.houseId ? first.houseId : null;
  if (!first || !houseId) throw new HttpsError('not-found', 'Dispute not found');
  await assertStaff(uid, houseId, 'Dispute not found');
  if (!awaitsStaffEvidence(first)) throw notAwaiting();
  if (!isInStaffFolder(input.storagePath, houseId, input.disputeId)) {
    throw new HttpsError('invalid-argument', "That file isn't in this dispute's folder.");
  }

  const facts = await objectFacts(input.storagePath);
  if (!STAFF_EVIDENCE_TYPES.includes(facts.contentType)) {
    throw new HttpsError('invalid-argument', 'Attach a PDF, JPEG or PNG file.');
  }
  if (!(facts.size > 0 && facts.size <= MAX_STAFF_EVIDENCE_BYTES)) {
    throw new HttpsError('invalid-argument', 'The file must be 4.5 MB or smaller.');
  }
  // The app's own name for it, with the extension its type needs: the issuer
  // gets the file named by kind and that extension (evidenceSources.ts).
  const name = input.storagePath.slice(input.storagePath.lastIndexOf('/') + 1);
  if (!isEvidenceFileName(name, input.kind, facts.contentType)) {
    throw new HttpsError('invalid-argument', "That file's name doesn't match its kind and type.");
  }

  const result = await db.runTransaction(async (txn) => {
    const record = (await txn.get(ref)).data() ?? {};
    if (record.houseId !== houseId || !awaitsStaffEvidence(record)) throw notAwaiting();
    if (storedEntries(record).some((e) => e.storagePath === input.storagePath)) {
      return { added: false, record };
    }
    // Checked here, after the replay check, so a retried attach still answers.
    if (!acceptsStaffFiles(record, Date.now())) {
      throw refused(
        'answer-in-progress',
        "Regroup is sending its answer to this dispute now, so files can't be added any more.",
      );
    }
    const refusal = limitRefusal(record, input.kind, facts.size);
    if (refusal) throw refusal;
    const raw = Array.isArray(record.staffEvidence) ? record.staffEvidence : [];
    const staffEvidence = [
      ...raw,
      {
        storagePath: input.storagePath,
        kind: input.kind,
        sizeBytes: facts.size,
        contentType: facts.contentType,
        addedBy: uid,
        // serverTimestamp() isn't allowed inside an array.
        addedAt: admin.firestore.Timestamp.now(),
      },
    ];
    txn.update(ref, {
      staffEvidence,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { added: true, record: { ...record, staffEvidence } };
  });

  logger.info('dispute_evidence.staff_file', {
    disputeId: input.disputeId,
    houseId,
    uid,
    kind: input.kind,
    added: result.added,
  });
  return { added: result.added, dispute: summarize(input.disputeId, result.record, Date.now()) };
});

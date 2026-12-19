import React, { useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  types,
} from '@react-native-documents/picker';
import { format } from 'date-fns';
import { RatsText } from '../../components/rats-text';
import RatsButton from '../../components/rats-button/rats-button';
import { logException } from '../../util/logging';
import { discardLocalFile } from '../../services/localFiles';
import { asCents, formatCents } from '../../util/money';
import { disputeEvidenceKeys } from '../../state/queries/disputeEvidenceQueries';
import {
  EVIDENCE_KIND_LABELS,
  EVIDENCE_STATUS_LABELS,
  addDisputeEvidence,
  evidenceErrorMessage,
  evidenceFileProblem,
  type DisputeEvidence,
  type EvidenceKind,
} from '../../services/disputeEvidence';
import { color, fontSize, normalize } from '../../styles/theme';

interface Props {
  dispute: DisputeEvidence;
  houseId: string;
  onClose: () => void;
}

const day = (ms: number | null) => (ms === null ? null : format(new Date(ms), 'MMM d, yyyy'));

/** The lines that tell staff where the dispute stands and when Regroup answers it. */
export function disputeTimeline(dispute: DisputeEvidence, nowMs: number): string[] {
  const lines = [
    `The resident's bank is disputing this ${formatCents(
      asCents(dispute.amountCents),
    )} rent payment. ` +
      'Regroup answers for the house with the payment record, and with any file you add here.',
  ];
  const due = day(dispute.dueByMs);
  if (due) lines.push(`Deadline: ${due}.`);
  const answer = day(dispute.answerAtMs);
  if (answer && dispute.answerAtMs !== null && dispute.answerAtMs > nowMs) {
    lines.push(`Regroup sends its answer around ${answer}. Files added after that aren't sent.`);
  } else if (answer) {
    lines.push("Regroup is sending its answer now, so files can't be added any more.");
  }
  return lines;
}

/**
 * Add evidence to a rent dispute (owners and managers; the server checks
 * again): one lease, one set of messages with the resident and one other
 * document, PDF/JPEG/PNG, 4.5 MB together. Shows the deadline and what each
 * attached file's state is. Files are stored under their kind, never their
 * name.
 */
const DisputeEvidenceModal: React.FC<Props> = ({ dispute, houseId, onClose }) => {
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  const add = useMutation({ mutationFn: addDisputeEvidence });

  const handleAdd = async (kind: EvidenceKind) => {
    setProblem(null);
    let file;
    try {
      [file] = await pick({ type: [types.pdf, types.images] });
    } catch (err) {
      if (!(isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED)) {
        logException(err, 'DisputeEvidenceModal: pick');
        setProblem('Could not open the file picker.');
      }
      return;
    }
    const issue = evidenceFileProblem(file, dispute.remainingBytes);
    if (issue || !file.uri || !file.type) {
      setProblem(issue ?? 'Choose a PDF, JPEG or PNG file.');
      return;
    }
    const mimeType = file.type;
    let localUri: string | undefined;
    try {
      // A local copy: the picked uri lasts only as long as the picker session.
      const [copy] = await keepLocalCopy({
        files: [{ uri: file.uri, fileName: `${kind}-evidence` }],
        destination: 'cachesDirectory',
      });
      if (copy.status === 'error') throw new Error('keepLocalCopy failed');
      localUri = copy.localUri;
      await add.mutateAsync({
        houseId,
        disputeId: dispute.disputeId,
        kind,
        localPath: copy.localUri,
        mimeType,
      });
      await queryClient.invalidateQueries({ queryKey: disputeEvidenceKeys.house(houseId) });
      Alert.alert('Evidence added', `${EVIDENCE_KIND_LABELS[kind]} will be sent with the answer.`);
    } catch (err) {
      logException(err, 'DisputeEvidenceModal: add');
      setProblem(evidenceErrorMessage(err));
    } finally {
      // Never leave the evidence file behind on the device.
      await discardLocalFile(localUri);
    }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView testID="dispute-evidence-modal" contentContainerStyle={styles.content}>
        <RatsText translate={false} text="Dispute evidence" style={styles.title} />
        {disputeTimeline(dispute, Date.now()).map((line) => (
          <RatsText key={line} translate={false} text={line} style={styles.text} />
        ))}
        <RatsText translate={false} text="Attached" style={styles.heading} />
        {dispute.attached.length === 0 ? (
          <RatsText translate={false} text="Nothing yet." style={styles.text} />
        ) : (
          dispute.attached.map((file) => (
            <View key={file.kind} testID={`evidence-attached-${file.kind}`} style={styles.row}>
              <RatsText
                translate={false}
                text={EVIDENCE_KIND_LABELS[file.kind]}
                style={styles.text}
              />
              <RatsText
                translate={false}
                text={EVIDENCE_STATUS_LABELS[file.status]}
                style={file.status === 'notSent' ? styles.error : styles.note}
              />
            </View>
          ))
        )}
        {dispute.openKinds.length > 0 ? (
          <RatsText
            translate={false}
            text={
              'PDF, JPEG or PNG; keep it to a few pages. Leave out anything about the ' +
              "resident's recovery or health."
            }
            style={styles.note}
          />
        ) : null}
        {problem ? (
          <View testID="evidence-error">
            <RatsText translate={false} text={problem} style={styles.error} />
          </View>
        ) : null}
        {dispute.openKinds.map((kind) => (
          <RatsButton
            key={kind}
            testID={`evidence-add-${kind}`}
            title={add.isPending ? 'Adding…' : `Add: ${EVIDENCE_KIND_LABELS[kind]}`}
            disabled={add.isPending}
            onPress={() => handleAdd(kind)}
            containerStyle={styles.button}
          />
        ))}
        <RatsButton
          testID="evidence-close"
          title="Close"
          light
          disabled={add.isPending}
          onPress={onClose}
          containerStyle={styles.button}
        />
      </ScrollView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  content: { padding: normalize(16) },
  title: { fontSize: fontSize.large, marginBottom: normalize(16) },
  heading: { fontSize: fontSize.regular, fontWeight: '600', marginVertical: normalize(8) },
  text: { fontSize: fontSize.regular, color: color.black, marginBottom: normalize(8) },
  note: { fontSize: fontSize.small, color: color.dark_grey, marginBottom: normalize(8) },
  error: { color: color.red, fontSize: fontSize.small, marginBottom: normalize(8) },
  row: { marginBottom: normalize(4) },
  button: { marginTop: normalize(8) },
});

export default DisputeEvidenceModal;

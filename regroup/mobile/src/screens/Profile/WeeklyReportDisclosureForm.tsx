import React, { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { RatsText } from '../../components/rats-text';
import ConfirmationButtons from '../../components/confirmation-buttons';
import { CARD_STYLE, color, fontSize, normalize } from '../../styles/theme';
import {
  checkWeeklyReportBasis,
  PURPOSE_MAX,
  RECIPIENT_MAX,
  type WeeklyReportBasis,
} from '../../services/weeklyReportBasis';

interface Props {
  onSubmit: (basis: WeeklyReportBasis) => void;
  onCancel: () => void;
}

/**
 * Who the weekly compliance report is for and why (owner decision
 * 2026-12-15), asked before anything is recorded or built. Both print on the
 * report and are stored on the server's record. Validation is shared with the
 * operator portal (services/weeklyReportBasis.ts).
 */
const WeeklyReportDisclosureForm = ({ onSubmit, onCancel }: Props) => {
  const [recipient, setRecipient] = useState('');
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const checked = checkWeeklyReportBasis({ recipient, purpose });
    if ('error' in checked) {
      setError(checked.error);
      return;
    }
    onSubmit(checked.basis);
  };

  return (
    <View style={[CARD_STYLE, styles.card]}>
      <RatsText
        style={styles.help}
        text="This report is recorded with who it is for and why. Both print on it, with the federal confidentiality notice (42 CFR part 2)."
      />
      <RatsText style={styles.label} text="Recipient" />
      <TextInput
        testID="weekly-report-recipient"
        style={styles.input}
        value={recipient}
        onChangeText={setRecipient}
        maxLength={RECIPIENT_MAX}
        placeholder="e.g. County Drug Court"
      />
      <RatsText style={styles.label} text="Purpose" />
      <TextInput
        testID="weekly-report-purpose"
        style={[styles.input, styles.multiline]}
        value={purpose}
        onChangeText={setPurpose}
        maxLength={PURPOSE_MAX}
        multiline
        placeholder="e.g. Weekly compliance check-in"
      />
      {error ? <RatsText style={styles.error} text={error} /> : null}
      <ConfirmationButtons
        container={styles.buttons}
        confirm={submit}
        cancel={onCancel}
        confirmButtonText="EXPORT"
        confirmTestID="weekly-report-export"
        cancelTestID="weekly-report-cancel"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  card: { padding: normalize(15) },
  help: { fontSize: fontSize.small, color: color.dark_grey, marginBottom: normalize(10) },
  label: { fontSize: fontSize.regular, marginTop: normalize(10), marginBottom: normalize(4) },
  input: {
    borderWidth: 1,
    borderColor: color.medium_grey,
    borderRadius: 6,
    paddingHorizontal: normalize(10),
    paddingVertical: normalize(8),
    fontSize: fontSize.regular,
  },
  multiline: { minHeight: normalize(70), textAlignVertical: 'top' },
  error: { color: color.red, fontSize: fontSize.small, marginTop: normalize(8) },
  buttons: { marginTop: normalize(15) },
});

export default WeeklyReportDisclosureForm;

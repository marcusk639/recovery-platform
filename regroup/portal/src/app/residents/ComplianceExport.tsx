import { useState, type FormEvent } from 'react';
import { useCurrentWeek } from '@mobile/hooks/activity/useCurrentWeek';
import { exportRecordedWeeklyReport } from '@mobile/services/weeklyReportRecord';
import {
  checkWeeklyReportBasis,
  PURPOSE_MAX,
  RECIPIENT_MAX,
  weeklyReportErrorMessage,
} from '@mobile/services/weeklyReportBasis';
import { useWeekSummary } from '@mobile/state/queries/activityQueries';
import { Alert } from '../../adapter/react-native';
import { useHouseAccess } from '../useHouseAccess';
import { reportGuest, reportRules, reportStats } from './compliance-text';

const button = {
  padding: '6px 12px',
  border: '1px solid #b9c6cf',
  borderRadius: 6,
  background: '#fff',
  color: '#1d3a4f',
  font: 'inherit',
  cursor: 'pointer',
};
const field = { display: 'block', width: '100%', marginTop: 4, font: 'inherit' };

// The phone's compliance export (GuestHome's handleExportPDF): the same inputs,
// the same report and the same messages. The print view stands in for the
// phone's share sheet. It counts as Reports, so peer leaders don't get it
// (owner decision, 2026-11-09). Before anything is built, the owner or manager
// says who the report is for and why, and the server records it with the
// resident's accounting of disclosures (owner decision 2026-12-15); it prints
// only if that succeeded. The checks and messages are the phone form's
// (services/weeklyReportBasis.ts); the phone's form itself is React Native.
export function ComplianceExport({ guest, house }: { guest: any; house: any }) {
  const { view } = useHouseAccess(house.id);
  const { startDate } = useCurrentWeek(house.timezone);
  const full = view === 'full';
  const { data: summary = null, isLoading } = useWeekSummary(
    guest.id,
    startDate,
    full && !!guest.id && !!startDate,
  );
  const [exporting, setExporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!full) return null;

  const phaseRules = house.phases?.[String(guest.phase)]?.rules ?? null;
  const onExport = async (event: FormEvent) => {
    event.preventDefault();
    if (!phaseRules || !summary) {
      Alert.alert('Export Error', 'Unable to generate report: missing guest or week data.');
      return;
    }
    const checked = checkWeeklyReportBasis({ recipient, purpose });
    if ('error' in checked) {
      setError(checked.error);
      return;
    }
    setAsking(false);
    setExporting(true);
    try {
      await exportRecordedWeeklyReport({
        houseId: house.id,
        guest: reportGuest(guest),
        stats: reportStats(summary.stats),
        weekStart: startDate,
        phaseRules: reportRules(phaseRules),
        basis: checked.basis,
      });
    } catch (err: unknown) {
      Alert.alert('Export Failed', weeklyReportErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };
  const close = () => {
    setAsking(false);
    setError(null);
  };

  if (!asking) {
    return (
      <button
        type="button"
        style={button}
        data-testid="export-compliance-report"
        disabled={isLoading || exporting}
        onClick={() => setAsking(true)}
      >
        Export compliance report
      </button>
    );
  }
  return (
    <form onSubmit={onExport} data-testid="export-compliance-report-form" style={{ maxWidth: 420 }}>
      <p style={{ fontSize: 13, margin: '0 0 8px' }}>
        This report is recorded with who it is for and why. Both print on it, with the federal
        confidentiality notice (42 CFR part 2).
      </p>
      <label style={{ display: 'block' }}>
        Recipient
        <input
          style={field}
          value={recipient}
          maxLength={RECIPIENT_MAX}
          placeholder="e.g. County Drug Court"
          onChange={(e) => setRecipient(e.target.value)}
        />
      </label>
      <label style={{ display: 'block', marginTop: 8 }}>
        Purpose
        <textarea
          style={field}
          rows={3}
          value={purpose}
          maxLength={PURPOSE_MAX}
          placeholder="e.g. Weekly compliance check-in"
          onChange={(e) => setPurpose(e.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" style={{ color: '#bb0000', fontSize: 13 }}>
          {error}
        </p>
      ) : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="button" style={button} onClick={close}>
          Cancel
        </button>
        <button type="submit" style={button} disabled={isLoading || exporting}>
          Export
        </button>
      </div>
    </form>
  );
}

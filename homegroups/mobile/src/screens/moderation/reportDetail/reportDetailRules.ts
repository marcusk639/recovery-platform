import type {ReportStatus} from '../../../types/schema';

/** Ban lengths offered in the Ban sheet; `days: undefined` is permanent. */
export const BAN_DURATION_OPTIONS = [
  {label: '24 hours', days: 1},
  {label: '7 days', days: 7},
  {label: '30 days', days: 30},
  {label: 'Permanent', days: undefined},
];

/** Preselected ban length, in days. */
export const DEFAULT_BAN_DAYS = 7;

export const getReasonLabel = (reason: string): string => {
  const labels: Record<string, string> = {
    harassment: 'Harassment or bullying',
    spam: 'Spam or promotional content',
    inappropriate: 'Inappropriate content',
    threatening: 'Threatening behavior',
    other: 'Other',
  };
  return labels[reason] || reason;
};

export const getContentTypeLabel = (contentType: string): string => {
  switch (contentType) {
    case 'message':
      return 'Chat Message';
    case 'announcement':
      return 'Announcement';
    case 'user':
      return 'User Profile';
    default:
      return 'Content';
  }
};

export const getStatusColor = (status: ReportStatus): string => {
  switch (status) {
    case 'pending':
      return '#FF9800';
    case 'reviewed':
      return '#2196F3';
    case 'actioned':
      return '#4CAF50';
    case 'dismissed':
      return '#9E9E9E';
    default:
      return '#757575';
  }
};

/** "pending" → "Pending". */
export const statusLabel = (status: string): string =>
  status.charAt(0).toUpperCase() + status.slice(1);

/** Replaces only the first underscore, as the banner always has. */
export const actionLabel = (action: string): string => action.replace('_', ' ');

/** First character, upper-cased, for an avatar. */
export const initialOf = (name: string): string => name.charAt(0).toUpperCase();

/** Trimmed notes, or undefined when there is nothing but whitespace. */
export const notesForSubmit = (notes: string): string | undefined =>
  notes.trim() || undefined;

/** The reason a ban records for a report's reason code. */
export const banReason = (reason: string): string =>
  `Reported for: ${getReasonLabel(reason)}`;

import {differenceInDays, format, parseISO} from 'date-fns';

/** "March 5, 2000"; an unparseable value is echoed back unchanged. */
export function formatSobrietyDate(dateString?: string): string {
  if (!dateString) return 'Not set';

  try {
    return format(parseISO(dateString), 'MMMM d, yyyy');
  } catch {
    return dateString;
  }
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Time since the sobriety date as "1 year, 2 months, 3 days", from a
 * 365-day year and a 30-day month. Days are the total modulo 30, not the
 * remainder after years and months, as the screen has always shown them.
 */
export function calculateSobrietyTime(
  dateString?: string,
  today: Date = new Date(),
): string {
  if (!dateString) return '';

  try {
    const days = differenceInDays(today, parseISO(dateString));

    const years = Math.floor(days / 365);
    const months = Math.floor((days % 365) / 30);
    const remainingDays = days % 30;

    const parts: string[] = [];
    if (years > 0) {
      parts.push(plural(years, 'year', 'years'));
    }
    if (months > 0) {
      parts.push(plural(months, 'month', 'months'));
    }
    if (remainingDays > 0 || (!years && !months)) {
      parts.push(plural(remainingDays, 'day', 'days'));
    }
    return parts.join(', ');
  } catch {
    return '';
  }
}

export const phoneDigits = (phone: string) => phone.replace(/\D/g, '');

/** "(555) 555-0100" for a 10-digit number; anything else is shown as typed. */
export function formatPhoneNumber(phone?: string): string {
  if (!phone) return 'Not available';

  const cleaned = phoneDigits(phone);
  if (cleaned.length === 10) {
    return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(
      6,
    )}`;
  }
  return phone;
}

export const telUrl = (phone: string) => `tel:${phoneDigits(phone)}`;

export const smsUrl = (phone: string, os: string) =>
  os === 'ios'
    ? `sms:${phoneDigits(phone)}`
    : `sms:${phoneDigits(phone)}?body=`;

type PositionTerm = {
  termStartDate?: Date | string | null;
  termEndDate?: Date | string | null;
  commitmentLength?: number;
};

export const hasTerm = (position: PositionTerm) =>
  Boolean(position.termStartDate || position.termEndDate);

/** "start - end", "start (N months)", "start", or "Started - end". */
export function termText(position: PositionTerm): string {
  const start = position.termStartDate
    ? new Date(position.termStartDate).toLocaleDateString()
    : 'Started';
  const end = position.termEndDate
    ? ` - ${new Date(position.termEndDate).toLocaleDateString()}`
    : position.commitmentLength
    ? ` (${position.commitmentLength} months)`
    : '';
  return `${start}${end}`;
}

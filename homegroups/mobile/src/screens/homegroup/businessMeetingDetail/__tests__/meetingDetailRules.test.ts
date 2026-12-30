import {
  INITIAL_EXPANDED_SECTIONS,
  agendaStatusIcon,
  agendaTypeLabel,
  attendeeId,
  formatMeetingDate,
  formatMeetingTime,
  isGroupAdmin,
  meetingDateMillis,
  memberName,
  statusColor,
  statusLabel,
  toggleAttendee,
  toggleSection,
} from '../meetingDetailRules';
import type {
  AgendaItem,
  BusinessMeeting,
} from '../../../../types/domain/business-meeting';

describe('isGroupAdmin', () => {
  it('is true for a uid in the admins list', () => {
    expect(isGroupAdmin({admins: ['a', 'b']}, 'b')).toBe(true);
  });

  it('is false for a uid not in the list', () => {
    expect(isGroupAdmin({admins: ['a']}, 'b')).toBe(false);
  });

  it('is false without a group or an admins list', () => {
    expect(isGroupAdmin(undefined, 'a')).toBe(false);
    expect(isGroupAdmin({}, 'a')).toBe(false);
  });
});

describe('toggleSection', () => {
  it('opens a closed section without changing the original', () => {
    const before = new Set(INITIAL_EXPANDED_SECTIONS);
    const after = toggleSection(before, 'minutes');
    expect([...after]).toEqual(['agenda', 'attendance', 'minutes']);
    expect([...before]).toEqual(['agenda', 'attendance']);
  });

  it('closes an open section', () => {
    expect([...toggleSection(new Set(['agenda', 'x']), 'agenda')]).toEqual([
      'x',
    ]);
  });
});

describe('formatMeetingDate', () => {
  it('spells out the weekday, month, day and year', () => {
    expect(formatMeetingDate(new Date(2026, 2, 4))).toBe(
      'Wednesday, March 4, 2026',
    );
  });
});

describe('formatMeetingTime', () => {
  it.each([
    ['00:00', '12:00 AM'],
    ['07:05', '7:05 AM'],
    ['12:00', '12:00 PM'],
    ['19:30', '7:30 PM'],
    ['23:59', '11:59 PM'],
    ['9:7', '9:07 AM'],
  ])('formats %s as %s', (time, expected) => {
    expect(formatMeetingTime(time)).toBe(expected);
  });
});

describe('status', () => {
  it.each([
    ['scheduled', 'Scheduled', '#2196F3'],
    ['in_progress', 'In Progress', '#FF9800'],
    ['completed', 'Completed', '#4CAF50'],
    ['cancelled', 'Cancelled', '#F44336'],
  ] as const)('labels %s as %s in %s', (status, label, color) => {
    expect(statusLabel(status)).toBe(label);
    expect(statusColor(status)).toBe(color);
  });

  it('passes an unknown status through in grey', () => {
    const unknown = 'postponed' as BusinessMeeting['status'];
    expect(statusLabel(unknown)).toBe('postponed');
    expect(statusColor(unknown)).toBe('#9E9E9E');
  });
});

describe('members', () => {
  const MEMBERS = [
    {id: 'm1', userId: 'u1', name: 'Ann'},
    {id: 'm2', name: 'Bo'},
    {id: 'm3', userId: 'u3'},
  ];

  it('names a member by uid or by member id', () => {
    expect(memberName(MEMBERS, 'u1')).toBe('Ann');
    expect(memberName(MEMBERS, 'm1')).toBe('Ann');
    expect(memberName(MEMBERS, 'm2')).toBe('Bo');
  });

  it('says Unknown for a missing member or a member without a name', () => {
    expect(memberName(MEMBERS, 'nobody')).toBe('Unknown');
    expect(memberName(MEMBERS, 'u3')).toBe('Unknown');
  });

  it('records attendance by uid, falling back to the member id', () => {
    expect(attendeeId(MEMBERS[0])).toBe('u1');
    expect(attendeeId(MEMBERS[1])).toBe('m2');
  });
});

describe('toggleAttendee', () => {
  it('adds an absent member at the end', () => {
    expect(toggleAttendee(['a'], 'b')).toEqual(['a', 'b']);
  });

  it('removes a present member', () => {
    expect(toggleAttendee(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });

  it('starts a list when there is none', () => {
    expect(toggleAttendee(undefined, 'a')).toEqual(['a']);
  });

  it('does not change the original list', () => {
    const before = ['a'];
    toggleAttendee(before, 'b');
    toggleAttendee(before, 'a');
    expect(before).toEqual(['a']);
  });
});

describe('agenda', () => {
  it.each([
    ['old_business', 'Old Business'],
    ['new_business', 'New Business'],
    ['report', 'Report'],
    ['election', 'Election'],
    ['other', 'Other'],
    ['anything', 'Other'],
  ])('labels type %s as %s', (type, label) => {
    expect(agendaTypeLabel(type as AgendaItem['type'])).toBe(label);
  });

  it.each([
    ['completed', 'check-circle'],
    ['in_progress', 'progress-clock'],
    ['tabled', 'table-arrow-right'],
    ['pending', 'circle-outline'],
  ])('shows status %s as %s', (status, icon) => {
    expect(agendaStatusIcon(status as AgendaItem['status'])).toBe(icon);
  });
});

describe('meetingDateMillis', () => {
  const when = new Date(Date.UTC(2026, 2, 4, 12));

  it('reads a Date', () => {
    expect(meetingDateMillis(when)).toBe(when.getTime());
  });

  it('parses a string or a number', () => {
    expect(meetingDateMillis('2026-03-04T12:00:00.000Z')).toBe(when.getTime());
    expect(meetingDateMillis(when.getTime())).toBe(when.getTime());
  });
});

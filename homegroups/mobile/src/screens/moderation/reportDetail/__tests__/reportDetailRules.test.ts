import {
  BAN_DURATION_OPTIONS,
  DEFAULT_BAN_DAYS,
  actionLabel,
  banReason,
  getContentTypeLabel,
  getReasonLabel,
  getStatusColor,
  initialOf,
  notesForSubmit,
  statusLabel,
} from '../reportDetailRules';

describe('BAN_DURATION_OPTIONS', () => {
  it('offers 1, 7 and 30 days and permanent, in that order', () => {
    expect(BAN_DURATION_OPTIONS).toEqual([
      {label: '24 hours', days: 1},
      {label: '7 days', days: 7},
      {label: '30 days', days: 30},
      {label: 'Permanent', days: undefined},
    ]);
  });

  it('defaults to one of the offered lengths: 7 days', () => {
    expect(DEFAULT_BAN_DAYS).toBe(7);
    expect(BAN_DURATION_OPTIONS.map(o => o.days)).toContain(DEFAULT_BAN_DAYS);
  });
});

describe('getReasonLabel', () => {
  it.each([
    ['harassment', 'Harassment or bullying'],
    ['spam', 'Spam or promotional content'],
    ['inappropriate', 'Inappropriate content'],
    ['threatening', 'Threatening behavior'],
    ['other', 'Other'],
  ])('%s → %s', (reason, label) => {
    expect(getReasonLabel(reason)).toBe(label);
  });

  it('passes an unknown reason through', () => {
    expect(getReasonLabel('made_up')).toBe('made_up');
    expect(getReasonLabel('')).toBe('');
  });
});

describe('getContentTypeLabel', () => {
  it.each([
    ['message', 'Chat Message'],
    ['announcement', 'Announcement'],
    ['user', 'User Profile'],
    ['photo', 'Content'],
    ['', 'Content'],
  ])('%p → %s', (type, label) => {
    expect(getContentTypeLabel(type)).toBe(label);
  });
});

describe('getStatusColor', () => {
  it.each([
    ['pending', '#FF9800'],
    ['reviewed', '#2196F3'],
    ['actioned', '#4CAF50'],
    ['dismissed', '#9E9E9E'],
    ['escalated', '#757575'],
  ])('%s → %s', (status, color) => {
    expect(getStatusColor(status as never)).toBe(color);
  });
});

describe('labels', () => {
  it('capitalises the status', () => {
    expect(statusLabel('pending')).toBe('Pending');
    expect(statusLabel('')).toBe('');
  });

  it('replaces only the first underscore of an action', () => {
    expect(actionLabel('content_removed')).toBe('content removed');
    expect(actionLabel('a_b_c')).toBe('a b_c');
    expect(actionLabel('none')).toBe('none');
  });

  it('takes an upper-case initial', () => {
    expect(initialOf('zed')).toBe('Z');
    expect(initialOf('')).toBe('');
  });

  it('builds the ban reason from the reason label', () => {
    expect(banReason('spam')).toBe('Reported for: Spam or promotional content');
    expect(banReason('made_up')).toBe('Reported for: made_up');
  });
});

describe('notesForSubmit', () => {
  it('trims notes', () => {
    expect(notesForSubmit('  fake notes \n')).toBe('fake notes');
  });

  it.each(['', '   ', '\n\t'])('sends undefined for %p', notes => {
    expect(notesForSubmit(notes)).toBeUndefined();
  });
});

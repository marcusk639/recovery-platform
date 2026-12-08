import {
  createFormError,
  firstAdminName,
  formatPostedDate,
  isGroupAdmin,
  isSubscriptionActive,
  oneHourFromNow,
  otherAdminGroups,
  plural,
  toggleGroupSelection,
  withDate,
  withTime,
} from '../announcementRules';
import type {HomeGroup} from '../../../../types';

const group = (fields: Partial<HomeGroup>) => fields as HomeGroup;

describe('isSubscriptionActive', () => {
  const trial = (isInTrial: boolean, isExpired: boolean, isActive: boolean) =>
    isSubscriptionActive({isInTrial, isExpired, isActive});

  it('is true for an unexpired trial or a paid subscription', () => {
    expect(trial(true, false, false)).toBe(true);
    expect(trial(false, true, true)).toBe(true);
  });

  it('is false for an expired trial or no subscription', () => {
    expect(trial(true, true, false)).toBe(false);
    expect(trial(false, false, false)).toBe(false);
  });
});

describe('isGroupAdmin', () => {
  it('is true only for a uid listed in admins', () => {
    expect(isGroupAdmin(group({admins: ['u1']}), 'u1')).toBe(true);
    expect(isGroupAdmin(group({admins: ['u1']}), 'u2')).toBe(false);
  });

  it('is false with no group or no admins', () => {
    expect(isGroupAdmin(undefined, 'u1')).toBe(false);
    expect(isGroupAdmin(group({}), 'u1')).toBe(false);
  });
});

describe('firstAdminName', () => {
  const members = [
    {userId: 'm1', name: 'Member'},
    {userId: 'a2', name: 'Blair'},
    {userId: 'a1', name: 'Alex'},
  ];

  it('names the first member, in member order, who is an admin', () => {
    expect(firstAdminName(group({admins: ['a1', 'a2']}), members)).toBe(
      'Blair',
    );
  });

  it('is undefined with no admins, no admin member or an empty name', () => {
    expect(firstAdminName(undefined, members)).toBeUndefined();
    expect(firstAdminName(group({admins: []}), members)).toBeUndefined();
    expect(firstAdminName(group({admins: ['zz']}), members)).toBeUndefined();
    expect(
      firstAdminName(group({admins: ['a1']}), [{userId: 'a1', name: ''}]),
    ).toBeUndefined();
  });
});

describe('otherAdminGroups', () => {
  it('drops the current group and missing entries, keeping order', () => {
    const groups = [
      group({id: 'g2'}),
      undefined,
      group({id: 'g1'}),
      group({id: 'g3'}),
    ];
    expect(otherAdminGroups(groups, 'g1').map(g => g.id)).toEqual(['g2', 'g3']);
  });
});

describe('toggleGroupSelection', () => {
  it('adds an unselected group and removes a selected one', () => {
    expect(toggleGroupSelection(['g1'], 'g2', 'g1')).toEqual(['g1', 'g2']);
    expect(toggleGroupSelection(['g1', 'g2'], 'g2', 'g1')).toEqual(['g1']);
  });

  it('never removes the current group', () => {
    const selected = ['g1'];
    expect(toggleGroupSelection(selected, 'g1', 'g1')).toBe(selected);
  });
});

describe('scheduling dates', () => {
  it('defaults to one hour after now', () => {
    expect(oneHourFromNow(1_000).getTime()).toBe(1_000 + 60 * 60 * 1000);
  });

  it('takes the day from a picked date and keeps the time', () => {
    const base = new Date(2026, 0, 15, 10, 30, 45);
    const result = withDate(base, new Date(2030, 6, 4, 23, 59));
    expect(result).toEqual(new Date(2030, 6, 4, 10, 30, 45));
    expect(base).toEqual(new Date(2026, 0, 15, 10, 30, 45));
  });

  it('takes the hour and minute from a picked time and keeps the rest', () => {
    const base = new Date(2026, 0, 15, 10, 30, 45);
    const result = withTime(base, new Date(2000, 1, 2, 7, 5, 9));
    expect(result).toEqual(new Date(2026, 0, 15, 7, 5, 45));
  });
});

describe('createFormError', () => {
  const now = new Date(2026, 0, 15, 12, 0);
  const form = {
    title: 'Title',
    content: 'Body',
    isScheduled: false,
    scheduledFor: new Date(2026, 0, 15, 11, 0),
  };

  it('accepts a filled, unscheduled form even with a past schedule date', () => {
    expect(createFormError(form, now)).toBeNull();
  });

  it('requires a non-blank title and content', () => {
    const message = 'Please enter both a title and content.';
    expect(createFormError({...form, title: '  '}, now)).toBe(message);
    expect(createFormError({...form, content: ''}, now)).toBe(message);
  });

  it('requires a scheduled time strictly in the future', () => {
    const message = 'Scheduled time must be in the future';
    const scheduled = {...form, isScheduled: true};
    expect(createFormError(scheduled, now)).toBe(message);
    expect(createFormError({...scheduled, scheduledFor: now}, now)).toBe(
      message,
    );
    const later = new Date(now.getTime() + 1);
    expect(createFormError({...scheduled, scheduledFor: later}, now)).toBe(
      null,
    );
  });

  it('reports a blank field before a past schedule', () => {
    expect(createFormError({...form, title: '', isScheduled: true}, now)).toBe(
      'Please enter both a title and content.',
    );
  });
});

describe('formatting', () => {
  it('formats the posted date as a short US date', () => {
    expect(formatPostedDate(new Date(2026, 0, 15))).toBe('Jan 15, 2026');
  });

  it('adds an s to every count but one', () => {
    expect([0, 1, 2].map(plural)).toEqual(['s', '', 's']);
  });
});

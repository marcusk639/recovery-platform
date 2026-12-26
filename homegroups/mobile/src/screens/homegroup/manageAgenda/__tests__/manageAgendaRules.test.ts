import type {AgendaItem} from '../../../../types/domain/business-meeting';
import type {GroupMemberEntity} from '../../../../store/slices/membersSlice';
import {
  AGENDA_TYPES,
  formFields,
  memberName,
  swappedOrders,
  typeColor,
  typeLabel,
  type AgendaFormValues,
} from '../manageAgendaRules';

const members = [
  {id: 'doc-a', userId: 'member-a', name: 'Fake Member A'},
  {id: 'member-c', name: 'Fake Member C'},
  {id: 'doc-n', userId: 'member-n'},
] as unknown as GroupMemberEntity[];

const items = (...ids: string[]) =>
  ids.map((id, i) => ({id, order: i * 10})) as unknown as AgendaItem[];

const form = (fields: Partial<AgendaFormValues> = {}): AgendaFormValues => ({
  title: 'Fake Title',
  description: '',
  type: 'new_business',
  presenter: 'member-a',
  timeAllotted: '',
  ...fields,
});

describe('AGENDA_TYPES', () => {
  it('lists the five types in form order', () => {
    expect(AGENDA_TYPES.map(t => t.value)).toEqual([
      'old_business',
      'new_business',
      'report',
      'election',
      'other',
    ]);
  });
});

describe('memberName', () => {
  it('matches a userId', () => {
    expect(memberName(members, 'member-a')).toBe('Fake Member A');
  });

  it('matches a member document id', () => {
    expect(memberName(members, 'doc-a')).toBe('Fake Member A');
    expect(memberName(members, 'member-c')).toBe('Fake Member C');
  });

  it('is Unknown for no match, a nameless member or no members', () => {
    expect(memberName(members, 'nobody')).toBe('Unknown');
    expect(memberName(members, 'member-n')).toBe('Unknown');
    expect(memberName([], 'member-a')).toBe('Unknown');
  });
});

describe('typeLabel and typeColor', () => {
  it.each([
    ['old_business', 'Old Business', '#9E9E9E'],
    ['new_business', 'New Business', '#2196F3'],
    ['report', 'Report', '#4CAF50'],
    ['election', 'Election', '#FF9800'],
    ['other', 'Other', '#757575'],
  ] as const)('%s is %s on %s', (t, label, color) => {
    expect(typeLabel(t)).toBe(label);
    expect(typeColor(t)).toBe(color);
  });

  it('falls back to the raw value and grey for an unknown type', () => {
    const odd = 'mystery' as AgendaItem['type'];
    expect(typeLabel(odd)).toBe('mystery');
    expect(typeColor(odd)).toBe('#757575');
  });
});

describe('formFields', () => {
  it('trims the title and description', () => {
    expect(
      formFields(form({title: '  Fake  ', description: ' Fake desc '})),
    ).toEqual({
      title: 'Fake',
      description: 'Fake desc',
      type: 'new_business',
      presenter: 'member-a',
      timeAllotted: undefined,
    });
  });

  it('turns a blank description into undefined', () => {
    expect(formFields(form({description: '   '})).description).toBeUndefined();
  });

  it.each([
    ['', undefined],
    ['10', 10],
    ['0', 0],
    ['007', 7],
    ['1.9', 1],
    ['-5', -5],
    ['5x', 5],
  ])('parses minutes %p as %p', (minutes, parsed) => {
    expect(formFields(form({timeAllotted: minutes})).timeAllotted).toBe(parsed);
  });

  it('gives NaN for non-numeric minutes', () => {
    expect(formFields(form({timeAllotted: 'abc'})).timeAllotted).toBeNaN();
  });

  it('passes type and presenter through', () => {
    expect(
      formFields(form({type: 'report', presenter: 'doc-a'})),
    ).toMatchObject({type: 'report', presenter: 'doc-a'});
  });
});

describe('swappedOrders', () => {
  it('swaps two neighbours and numbers by position', () => {
    expect(swappedOrders(items('a', 'b', 'c'), 1, 0)).toEqual([
      {id: 'b', order: 0},
      {id: 'a', order: 1},
      {id: 'c', order: 2},
    ]);
    expect(swappedOrders(items('a', 'b', 'c'), 1, 2)).toEqual([
      {id: 'a', order: 0},
      {id: 'c', order: 1},
      {id: 'b', order: 2},
    ]);
  });

  it('ignores the stored order values', () => {
    expect(swappedOrders(items('a', 'b'), 0, 1)).toEqual([
      {id: 'b', order: 0},
      {id: 'a', order: 1},
    ]);
  });

  it('does not mutate the input', () => {
    const input = items('a', 'b');
    swappedOrders(input, 0, 1);
    expect(input.map(i => i.id)).toEqual(['a', 'b']);
  });
});

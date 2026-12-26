import type {AgendaItem} from '../../../types/domain/business-meeting';
import type {GroupMemberEntity} from '../../../store/slices/membersSlice';

export type AgendaItemType = AgendaItem['type'];

export const AGENDA_TYPES: {value: AgendaItemType; label: string}[] = [
  {value: 'old_business', label: 'Old Business'},
  {value: 'new_business', label: 'New Business'},
  {value: 'report', label: 'Report'},
  {value: 'election', label: 'Election'},
  {value: 'other', label: 'Other'},
];

/** The member's name, matched by userId or member document id. */
export function memberName(
  members: GroupMemberEntity[],
  userId: string,
): string {
  const member = members.find(m => m.userId === userId || m.id === userId);
  return member?.name || 'Unknown';
}

export function typeLabel(t: AgendaItemType): string {
  return AGENDA_TYPES.find(at => at.value === t)?.label || t;
}

export function typeColor(t: AgendaItemType): string {
  switch (t) {
    case 'old_business':
      return '#9E9E9E';
    case 'new_business':
      return '#2196F3';
    case 'report':
      return '#4CAF50';
    case 'election':
      return '#FF9800';
    default:
      return '#757575';
  }
}

export type AgendaFormValues = {
  title: string;
  description: string;
  type: AgendaItemType;
  presenter: string;
  timeAllotted: string;
};

/**
 * The item fields the form saves: trimmed title, a blank description as
 * undefined, and the minutes parsed with parseInt (blank as undefined).
 */
export function formFields(form: AgendaFormValues) {
  return {
    title: form.title.trim(),
    description: form.description.trim() || undefined,
    type: form.type,
    presenter: form.presenter,
    timeAllotted: form.timeAllotted
      ? parseInt(form.timeAllotted, 10)
      : undefined,
  };
}

/**
 * Every item's new order after swapping positions `index` and `other`,
 * numbered by array position (the stored order values are ignored).
 */
export function swappedOrders(
  agendaItems: AgendaItem[],
  index: number,
  other: number,
): {id: string; order: number}[] {
  const items = [...agendaItems];
  const temp = items[index];
  items[index] = items[other];
  items[other] = temp;

  return items.map((item, i) => ({id: item.id, order: i}));
}

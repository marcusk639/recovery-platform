import {MeetingInstance} from '../../../types';

/** Returns true if `now` is within [scheduledAt - 30min, scheduledAt + 30min]. */
export function isWithinCheckInWindow(scheduledAt: Date): boolean {
  const nowMs = Date.now();
  const scheduledMs = scheduledAt.getTime();
  const windowMs = 30 * 60 * 1000;
  return nowMs >= scheduledMs - windowMs && nowMs <= scheduledMs + windowMs;
}

/** The editable fields of a meeting instance, as the form holds them. */
export type InstanceForm = {
  scheduledAt: Date;
  location: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  locationName: string;
  isOnline: boolean;
  link: string;
  onlineNotes: string;
  isCancelled: boolean;
  instanceNotice: string;
  isPublic: boolean;
  /** V3.5: the step being studied (only relevant when format === 'step_study'). */
  currentStep: string;
};

/** The form's values for `instance`; empty values while it is not loaded. */
export function formFromInstance(
  instance: MeetingInstance | undefined,
): InstanceForm {
  return {
    scheduledAt: instance?.scheduledAt || new Date(),
    location: instance?.location || '',
    address: instance?.address || '',
    city: instance?.city || '',
    state: instance?.state || '',
    zip: instance?.zip || '',
    locationName: instance?.locationName || '',
    isOnline: instance?.isOnline || false,
    link: instance?.link || '',
    onlineNotes: instance?.onlineNotes || '',
    isCancelled: instance?.isCancelled || false,
    instanceNotice: instance?.instanceNotice || '',
    isPublic: instance?.isPublic ?? false,
    currentStep: String((instance as any)?.currentStep ?? ''),
  };
}

/** The updates updateMeetingInstance saves for the form. */
export function instanceUpdates(form: InstanceForm) {
  return {
    scheduledAt: form.scheduledAt,
    location: form.location || undefined,
    address: form.address || undefined,
    city: form.city || undefined,
    state: form.state || undefined,
    zip: form.zip || undefined,
    locationName: form.locationName || undefined,
    isOnline: form.isOnline,
    link: form.link || null,
    onlineNotes: form.onlineNotes || null,
    isCancelled: form.isCancelled,
    instanceNotice: form.instanceNotice || null,
    isPublic: form.isPublic,
  };
}

/** The step to persist on the meeting template, or null unless it is 1-12. */
export function stepToSave(currentStep: string): number | null {
  const stepNum = parseInt(currentStep, 10);
  return !isNaN(stepNum) && stepNum >= 1 && stepNum <= 12 ? stepNum : null;
}

/** Whether the step field accepts `text`: empty, or digits reading 1-12. */
export function isAcceptedStepInput(text: string): boolean {
  const num = parseInt(text, 10);
  return text === '' || (!isNaN(num) && num >= 1 && num <= 12);
}

/** `base` moved to the local calendar day of `selected`, same local time. */
export function withDateOf(base: Date, selected: Date): Date {
  const newDate = new Date(base);
  newDate.setFullYear(
    selected.getFullYear(),
    selected.getMonth(),
    selected.getDate(),
  );
  return newDate;
}

/** `base` at the local hour and minute of `selected`, same local day. */
export function withTimeOf(base: Date, selected: Date): Date {
  const newDate = new Date(base);
  newDate.setHours(selected.getHours(), selected.getMinutes());
  return newDate;
}

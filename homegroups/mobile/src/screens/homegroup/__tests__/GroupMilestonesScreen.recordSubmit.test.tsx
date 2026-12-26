import {ReactTestInstance} from 'react-test-renderer';
import {StyleSheet} from 'react-native';
import {
  act,
  alertCalls,
  asAdmin,
  byTestID,
  callsTo,
  deferred,
  doc,
  flush,
  hasText,
  isOpen,
  logger,
  mockCallable,
  modal,
  pressChip,
  pressableOf,
  pressID,
  pressText,
  render,
  respond,
  seedMilestones,
  setUp,
  typeInto,
} from '../../../__tests__/groupMilestonesHarness';

setUp();

async function openFor(fields: Parameters<typeof doc>[0] = {}) {
  asAdmin();
  seedMilestones({upcoming: [doc(fields)]});
  const root = await render();
  await pressID(root, 'upcoming-milestone-g1_uA');
  return root;
}
const submit = (root: ReactTestInstance) =>
  root.findAll(
    n =>
      n.props.testID === 'record-milestone-submit' &&
      typeof n.props.onPress === 'function',
  )[0];
const cancel = (root: ReactTestInstance) =>
  pressableOf(
    modal(root, 'record-milestone-modal').find(
      n => n.type === 'Text' && n.props.children === 'Cancel',
    ),
  );

describe('GroupMilestonesScreen — recordMilestone arguments', () => {
  it('sends the group, member, milestone and prefilled date', async () => {
    const root = await openFor();
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')).toStrictEqual([
      {
        groupId: 'g1',
        memberId: 'g1_uA',
        days: 365,
        sobrietyDate: '2000-01-01',
        notes: undefined,
      },
    ]);
  });

  it('sends the milestone picked and the date typed', async () => {
    const root = await openFor();
    await pressChip(root, '90 Days');
    await typeInto(root, 'sobriety-date-input', '1999-12-31');
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')[0]).toMatchObject({
      days: 90,
      sobrietyDate: '1999-12-31',
    });
  });

  it('sends no date when the field is cleared', async () => {
    const root = await openFor();
    await typeInto(root, 'sobriety-date-input', '');
    await pressID(root, 'record-milestone-submit');
    const [sent] = callsTo('recordMilestone');
    expect(sent).toHaveProperty('sobrietyDate', undefined);
  });

  it('sends no date for a member who has none on file', async () => {
    const root = await openFor({sobrietyDate: ''});
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')[0].sobrietyDate).toBeUndefined();
  });

  it.each([
    ['trimmed', '  Fake note  ', 'Fake note'],
    ['dropped when blank', '   ', undefined],
    ['dropped when empty', '', undefined],
  ])('sends notes %s', async (_l, typed, sent) => {
    const root = await openFor();
    await typeInto(root, 'notes-input', typed);
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')[0].notes).toBe(sent);
  });

  it('defaults to 30 days for a member with no next milestone', async () => {
    const root = await openFor({nextMilestoneDays: undefined});
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')[0].days).toBe(30);
    expect(alertCalls()).toContainEqual([
      'Success',
      '30 Days milestone recorded!',
    ]);
  });
});

describe('GroupMilestonesScreen — while recording', () => {
  it('disables both buttons and spins in place of the label', async () => {
    const pending = deferred<unknown>();
    respond('recordMilestone', () => pending.promise);
    const root = await openFor();
    expect(hasText(root, 'Record Chip')).toBe(true);

    await act(async () => {
      submit(root).props.onPress();
      await flush();
    });
    expect(submit(root).props.disabled).toBe(true);
    expect(cancel(root).props.disabled).toBe(true);
    expect(hasText(root, 'Record Chip')).toBe(false);
    expect(StyleSheet.flatten(submit(root).props.style).backgroundColor).toBe(
      '#BDBDBD',
    );
    expect(
      submit(root).findAll(n => n.type === 'ActivityIndicator'),
    ).toHaveLength(1);

    await act(async () => {
      pending.resolve({data: {success: true}});
      await flush();
    });
    expect(isOpen(root, 'record-milestone-modal')).toBe(false);
  });
});

describe('GroupMilestonesScreen — after a recorded chip', () => {
  it('closes the form, offers the card, reloads, then confirms', async () => {
    const root = await openFor();
    await pressID(root, 'record-milestone-submit');
    expect(isOpen(root, 'record-milestone-modal')).toBe(false);
    expect(isOpen(root, 'share-card-modal')).toBe(true);
    expect(mockCallable.mock.calls.map(c => c[0])).toEqual([
      'getMilestones',
      'recordMilestone',
      'getMilestones',
    ]);
    expect(alertCalls()).toEqual([['Success', '1 Year milestone recorded!']]);
  });

  it('confirms only after the reload finishes', async () => {
    const root = await openFor();
    const reload = deferred<unknown>();
    respond('getMilestones', () => reload.promise);
    await act(async () => {
      submit(root).props.onPress();
      await flush();
    });
    expect(alertCalls()).toEqual([]);
    expect(isOpen(root, 'share-card-modal')).toBe(true);
    await act(async () => {
      reload.resolve({data: {all: [], upcoming: [], recent: []}});
      await flush();
    });
    expect(alertCalls()).toEqual([['Success', '1 Year milestone recorded!']]);
  });

  it('still confirms when the reload fails', async () => {
    const root = await openFor();
    respond('getMilestones', () => Promise.reject(new Error('offline')));
    await pressID(root, 'record-milestone-submit');
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load milestones.'],
      ['Success', '1 Year milestone recorded!'],
    ]);
  });

  it('shows the reloaded data', async () => {
    const root = await openFor();
    seedMilestones({upcoming: []});
    await pressID(root, 'record-milestone-submit');
    expect(hasText(root, 'No milestones in the next 30 days')).toBe(true);
  });

  it('labels the confirmation with the milestone picked', async () => {
    const root = await openFor();
    await pressChip(root, '5 Years');
    await pressID(root, 'record-milestone-submit');
    expect(alertCalls()).toEqual([['Success', '5 Years milestone recorded!']]);
  });

  it('opens the next row fresh', async () => {
    asAdmin();
    seedMilestones({
      upcoming: [doc(), doc({memberId: 'g1_uB', displayName: 'Test Member B'})],
    });
    const root = await render();
    await pressID(root, 'upcoming-milestone-g1_uA');
    await typeInto(root, 'notes-input', 'Fake note');
    await pressID(root, 'record-milestone-submit');
    await pressText(root, 'Skip');
    await pressID(root, 'upcoming-milestone-g1_uB');
    expect(byTestID(root, 'notes-input')[0].props.value).toBe('');
  });
});

describe('GroupMilestonesScreen — a failed record', () => {
  it('shows the server message, logs it and keeps the form open', async () => {
    const failure = new Error('Only admins can record chips');
    respond('recordMilestone', () => Promise.reject(failure));
    const root = await openFor();
    await pressID(root, 'record-milestone-submit');

    expect(alertCalls()).toEqual([['Error', 'Only admins can record chips']]);
    expect(logger.error).toHaveBeenCalledWith(
      'Error recording milestone',
      failure,
    );
    expect(isOpen(root, 'record-milestone-modal')).toBe(true);
    expect(isOpen(root, 'share-card-modal')).toBe(false);
    expect(callsTo('getMilestones')).toHaveLength(1);
    expect(submit(root).props.disabled).toBe(false);
  });

  it.each([
    ['an empty message', new Error('')],
    ['no message', {}],
  ])('falls back to a generic message for %s', async (_l, failure) => {
    respond('recordMilestone', () => Promise.reject(failure));
    const root = await openFor();
    await pressID(root, 'record-milestone-submit');
    expect(alertCalls()).toEqual([['Error', 'Failed to record milestone.']]);
  });

  it('can be retried', async () => {
    respond('recordMilestone', () => Promise.reject(new Error('x')));
    const root = await openFor();
    await pressID(root, 'record-milestone-submit');
    respond('recordMilestone', () => Promise.resolve({data: {}}));
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')).toHaveLength(2);
    expect(isOpen(root, 'share-card-modal')).toBe(true);
  });
});

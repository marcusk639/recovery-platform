/**
 * ReportDetailScreen characterization: which controls each report status
 * shows (only pending reports can be acted on), the admin notes field, and
 * the processing state.
 */
import {
  setUp,
  render,
  rerender,
  mockState,
  fakeReport,
  hasText,
  hosts,
  iconNames,
  notesInput,
  typeNotes,
  textNode,
  pressableOf,
  pressText,
  pressAlertButton,
  releaseHeld,
  alertSpy,
} from '../../../__tests__/reportDetailHarness';

setUp();

const ACTION_LABELS = ['Dismiss', 'Warn', 'Remove', 'Ban'];

const renderWith = async (fields: Record<string, unknown>) => {
  mockState.report = fakeReport(fields);
  return render();
};

describe('pending report', () => {
  it('shows Dismiss, Warn, Remove and Ban with their icons', async () => {
    const tree = await render();
    ACTION_LABELS.forEach(l => expect(hasText(tree.root, l)).toBe(true));
    expect(iconNames(tree.root)).toEqual(
      expect.arrayContaining(['close', 'alert', 'delete', 'account-cancel']),
    );
    ACTION_LABELS.forEach(l =>
      expect(pressableOf(textNode(tree.root, l)).props.disabled).toBe(false),
    );
  });

  it('keeps the action icons in button order', async () => {
    const tree = await render();
    const names = iconNames(tree.root);
    const order = ['close', 'alert', 'delete', 'account-cancel'].map(n =>
      names.lastIndexOf(n),
    );
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('hides Remove for a reported user profile', async () => {
    const tree = await renderWith({contentType: 'user'});
    expect(hasText(tree.root, 'Remove')).toBe(false);
    expect(iconNames(tree.root)).not.toContain('delete');
    ['Dismiss', 'Warn', 'Ban'].forEach(l =>
      expect(hasText(tree.root, l)).toBe(true),
    );
  });

  it.each(['message', 'announcement'])(
    'shows Remove for reported %s content',
    async contentType => {
      const tree = await renderWith({contentType});
      expect(hasText(tree.root, 'Remove')).toBe(true);
    },
  );

  it('shows an empty admin notes field with its placeholder', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Admin Notes')).toBe(true);
    const input = notesInput(tree.root);
    expect(input.props.value).toBe('');
    expect(input.props.placeholder).toBe(
      'Add notes about your decision (optional)...',
    );
    expect(input.props.placeholderTextColor).toBe('#999');
    expect(input.props.multiline).toBe(true);
    expect(input.props.numberOfLines).toBe(3);
    expect(input.props.textAlignVertical).toBe('top');
  });

  it('prefills the field from existing admin notes', async () => {
    const tree = await renderWith({adminNotes: 'fake earlier notes'});
    expect(notesInput(tree.root).props.value).toBe('fake earlier notes');
  });

  it('typing updates the field', async () => {
    const tree = await render();
    await typeNotes(tree.root, 'fake typed notes');
    expect(notesInput(tree.root).props.value).toBe('fake typed notes');
  });

  it('a report update with notes replaces what was typed', async () => {
    const tree = await render();
    await typeNotes(tree.root, 'fake typed notes');
    mockState.report = fakeReport({adminNotes: 'fake stored notes'});
    await rerender(tree);
    expect(notesInput(tree.root).props.value).toBe('fake stored notes');
  });

  it('a report update without notes keeps what was typed', async () => {
    const tree = await render();
    await typeNotes(tree.root, 'fake typed notes');
    mockState.report = fakeReport({description: 'fake changed'});
    await rerender(tree);
    expect(notesInput(tree.root).props.value).toBe('fake typed notes');
  });
});

describe.each(['reviewed', 'actioned', 'dismissed'])('%s report', status => {
  it('shows no action buttons and no notes field', async () => {
    const tree = await renderWith({status});
    ACTION_LABELS.forEach(l => expect(hasText(tree.root, l)).toBe(false));
    expect(hosts(tree.root, 'TextInput')).toHaveLength(0);
    expect(hasText(tree.root, 'Admin Notes')).toBe(false);
  });
});

describe('processing', () => {
  it('shows an overlay and disables every action while a review is in flight', async () => {
    mockState.hold.add('reports/reviewReport');
    const tree = await render();
    await pressText(tree.root, 'Dismiss');
    await pressAlertButton('Dismiss');

    expect(hasText(tree.root, 'Processing...')).toBe(true);
    const spinner = hosts(tree.root, 'ActivityIndicator');
    expect(spinner).toHaveLength(1);
    expect(spinner[0].props.color).toBe('#fff');
    expect(spinner[0].props.size).toBe('large');
    ACTION_LABELS.forEach(l =>
      expect(pressableOf(textNode(tree.root, l)).props.disabled).toBe(true),
    );

    await releaseHeld();
    expect(hasText(tree.root, 'Processing...')).toBe(false);
  });

  it('re-enables the actions after a failed review', async () => {
    mockState.hold.add('reports/reviewReport');
    mockState.failures['reports/reviewReport'] = 'fake failure';
    const tree = await render();
    await pressText(tree.root, 'Warn');
    await pressAlertButton('Send Warning');
    expect(hasText(tree.root, 'Processing...')).toBe(true);

    await releaseHeld();
    expect(hasText(tree.root, 'Processing...')).toBe(false);
    ACTION_LABELS.forEach(l =>
      expect(pressableOf(textNode(tree.root, l)).props.disabled).toBe(false),
    );
  });

  it('opening a confirm dialog alone does not start processing', async () => {
    const tree = await render();
    await pressText(tree.root, 'Dismiss');
    expect(alertSpy()).toHaveBeenCalledTimes(1);
    expect(hasText(tree.root, 'Processing...')).toBe(false);
  });
});

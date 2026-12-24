/**
 * ReportDetailScreen characterization: the Ban flow (duration sheet, the
 * banUser then reviewReport dispatches, success and failure, insets).
 */
import {
  setUp,
  render,
  act,
  mockState,
  mockGoBack,
  mockRouteParams,
  fakeReport,
  REPORTED_NAME,
  reviewReport,
  banUser,
  showMessage,
  alertSpy,
  hasText,
  hosts,
  textNode,
  pressableOf,
  pressText,
  releaseHeld,
  styleOf,
  typeNotes,
  dispatchedTypes,
} from '../../../__tests__/reportDetailHarness';

setUp();

const SUBTITLE = `How long should ${REPORTED_NAME} be banned?`;
const OPTIONS = ['24 hours', '7 days', '30 days', 'Permanent'];

const sheetOpen = (root: any) => hasText(root, SUBTITLE);

async function openSheet() {
  const tree = await render();
  await pressText(tree.root, 'Ban');
  return tree;
}

/** The Ban User button inside the sheet (the title is the other "Ban User"). */
const confirmButton = (root: any) =>
  hosts(root, 'Modal')[0]
    .findAll(
      (n: any) =>
        typeof n.props.onPress === 'function' && 'disabled' in n.props,
    )
    .pop();

const pressConfirm = async (root: any) => {
  const node = confirmButton(root);
  if (node.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    node.props.onPress();
    await new Promise(r => setImmediate(r));
  });
};

/** Options shown with a check mark, by label. */
const checked = (root: any) =>
  OPTIONS.filter(label =>
    pressableOf(textNode(root, label))
      .findAll((n: any) => n.type === 'Icon')
      .some((n: any) => n.props.name === 'check'),
  );

describe('the duration sheet', () => {
  it('is closed until Ban is pressed, and Ban asks no Alert', async () => {
    const tree = await render();
    expect(sheetOpen(tree.root)).toBe(false);
    await pressText(tree.root, 'Ban');
    expect(sheetOpen(tree.root)).toBe(true);
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(banUser).not.toHaveBeenCalled();
  });

  it('shows the title, the four options in order, Cancel and Ban User', async () => {
    const tree = await openSheet();
    const modal = hosts(tree.root, 'Modal')[0];
    expect(modal.props.visible).toBe(true);
    expect(modal.props.animationType).toBe('slide');
    expect(modal.props.transparent).toBe(true);
    const sheetTexts = modal
      .findAll((n: any) => n.type === 'Text')
      .map((n: any) => [n.props.children].flat().join(''));
    expect(sheetTexts).toEqual([
      'Ban User',
      SUBTITLE,
      ...OPTIONS,
      'Cancel',
      'Ban User',
    ]);
  });

  it('preselects 7 days', async () => {
    const tree = await openSheet();
    expect(checked(tree.root)).toEqual(['7 days']);
    const selected = pressableOf(textNode(tree.root, '7 days'));
    expect(styleOf(selected).borderColor).toBe('#F44336');
    expect(styleOf(textNode(tree.root, '7 days')).fontWeight).toBe('600');
    expect(styleOf(textNode(tree.root, '30 days')).fontWeight).toBeUndefined();
  });

  it.each(OPTIONS)('selecting %s moves the check mark', async label => {
    const tree = await openSheet();
    await pressText(tree.root, label);
    expect(checked(tree.root)).toEqual([label]);
  });

  it('Cancel closes the sheet without banning', async () => {
    const tree = await openSheet();
    await pressText(tree.root, 'Cancel');
    expect(sheetOpen(tree.root)).toBe(false);
    expect(banUser).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('the hardware back request closes the sheet', async () => {
    const tree = await openSheet();
    await act(async () => {
      hosts(tree.root, 'Modal')[0].props.onRequestClose();
    });
    expect(sheetOpen(tree.root)).toBe(false);
  });

  it('keeps the selection after closing and reopening', async () => {
    const tree = await openSheet();
    await pressText(tree.root, '30 days');
    await pressText(tree.root, 'Cancel');
    await pressText(tree.root, 'Ban');
    expect(checked(tree.root)).toEqual(['30 days']);
  });
});

describe('bottom inset', () => {
  const sheet = (root: any) =>
    hosts(root, 'Modal')[0].findAll(
      (n: any) => n.type === 'View' && styleOf(n).borderTopLeftRadius === 20,
    )[0];

  it('keeps 40 bottom padding with no inset', async () => {
    const tree = await openSheet();
    expect(styleOf(sheet(tree.root)).paddingBottom).toBe(40);
  });

  it('adds the modal bottom inset to the padding', async () => {
    mockState.modalBottom = 24;
    const tree = await openSheet();
    expect(styleOf(sheet(tree.root)).paddingBottom).toBe(64);
  });
});

describe('confirming a ban', () => {
  it.each([
    ['24 hours', 1],
    ['7 days', 7],
    ['30 days', 30],
    ['Permanent', undefined],
  ])('%s bans for durationDays %p', async (label, days) => {
    const tree = await openSheet();
    await pressText(tree.root, label);
    await pressConfirm(tree.root);
    expect(banUser).toHaveBeenCalledTimes(1);
    expect(banUser).toHaveBeenCalledWith({
      userId: 'reported-uid',
      userName: REPORTED_NAME,
      groupId: 'g1',
      reason: 'Reported for: Harassment or bullying',
      reportId: 'r1',
      durationDays: days,
    });
  });

  it('bans in the route group and labels the reason', async () => {
    mockRouteParams.groupId = 'g-route';
    mockState.report = fakeReport({groupId: 'g-doc', reason: 'made_up'});
    const tree = await openSheet();
    await pressConfirm(tree.root);
    expect(banUser).toHaveBeenCalledWith(
      expect.objectContaining({
        groupId: 'g-route',
        reason: 'Reported for: made_up',
      }),
    );
  });

  it('then marks the report actioned / user_banned with trimmed notes', async () => {
    const tree = await render();
    await typeNotes(tree.root, ' fake ban notes ');
    await pressText(tree.root, 'Ban');
    await pressConfirm(tree.root);
    expect(dispatchedTypes()).toEqual([
      'reports/banUser',
      'reports/reviewReport',
    ]);
    expect(reviewReport).toHaveBeenCalledWith({
      reportId: 'r1',
      status: 'actioned',
      action: 'user_banned',
      adminNotes: 'fake ban notes',
    });
  });

  it('sends undefined notes when none were typed', async () => {
    const tree = await openSheet();
    await pressConfirm(tree.root);
    expect((reviewReport as any).mock.calls[0][0]).toHaveProperty(
      'adminNotes',
      undefined,
    );
  });

  it('reports success, closes the sheet and goes back', async () => {
    const tree = await openSheet();
    await pressConfirm(tree.root);
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(showMessage).toHaveBeenCalledWith({
      message: 'User banned',
      description: `${REPORTED_NAME} has been banned from the group`,
      type: 'success',
    });
    expect(sheetOpen(tree.root)).toBe(false);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(hasText(tree.root, 'Processing...')).toBe(false);
  });

  it('shows a spinner in place of the label and disables it while banning', async () => {
    mockState.hold.add('reports/banUser');
    const tree = await openSheet();
    await pressConfirm(tree.root);
    const button = confirmButton(tree.root);
    expect(button.props.disabled).toBe(true);
    const spinner = button.findAll((n: any) => n.type === 'ActivityIndicator');
    expect(spinner).toHaveLength(1);
    expect(spinner[0].props.size).toBe('small');
    expect(hasText(tree.root, 'Processing...')).toBe(true);
    expect(reviewReport).not.toHaveBeenCalled();
    await releaseHeld();
    expect(reviewReport).toHaveBeenCalledTimes(1);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});

describe('a failed ban', () => {
  it('when banUser fails: shows the error, skips the review, stays open', async () => {
    mockState.failures['reports/banUser'] = 'fake ban rejection';
    const tree = await openSheet();
    await pressConfirm(tree.root);
    expect(reviewReport).not.toHaveBeenCalled();
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Failed to ban user',
      description: 'fake ban rejection',
      type: 'danger',
    });
    expect(sheetOpen(tree.root)).toBe(true);
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(confirmButton(tree.root).props.disabled).toBe(false);
    expect(hasText(tree.root, 'Processing...')).toBe(false);
  });

  it('when the review fails after the ban: same error, no success, stays', async () => {
    mockState.failures['reports/reviewReport'] = 'fake review rejection';
    const tree = await openSheet();
    await pressConfirm(tree.root);
    expect(banUser).toHaveBeenCalledTimes(1);
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Failed to ban user',
      description: 'fake review rejection',
      type: 'danger',
    });
    expect(sheetOpen(tree.root)).toBe(true);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it.each([undefined, ''])(
    'with error %p falls back to "Please try again"',
    async error => {
      mockState.failures['reports/banUser'] = error;
      const tree = await openSheet();
      await pressConfirm(tree.root);
      expect(showMessage).toHaveBeenCalledWith(
        expect.objectContaining({description: 'Please try again'}),
      );
    },
  );
});

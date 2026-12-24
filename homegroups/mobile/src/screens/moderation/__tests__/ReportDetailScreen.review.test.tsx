/**
 * ReportDetailScreen characterization: Dismiss, Warn and Remove, each with
 * its confirm dialog, the reviewReport call it dispatches, and the outcome.
 */
import {
  setUp,
  render,
  mockState,
  mockDispatch,
  mockGoBack,
  fakeReport,
  REPORTED_NAME,
  reviewReport,
  banUser,
  showMessage,
  alertSpy,
  lastAlertButtons,
  pressAlertButton,
  pressText,
  typeNotes,
  dispatchedTypes,
} from '../../../__tests__/reportDetailHarness';

setUp();

type Case = {
  button: string;
  title: string;
  message: string;
  confirm: string;
  confirmStyle: string | undefined;
  status: string;
  action: string;
};

const CASES: Case[] = [
  {
    button: 'Dismiss',
    title: 'Dismiss Report',
    message:
      'Are you sure you want to dismiss this report? This action indicates no violation was found.',
    confirm: 'Dismiss',
    confirmStyle: undefined,
    status: 'dismissed',
    action: 'none',
  },
  {
    button: 'Warn',
    title: 'Warn User',
    message: `Send a warning to ${REPORTED_NAME}? They will be notified that their behavior has been flagged.`,
    confirm: 'Send Warning',
    confirmStyle: undefined,
    status: 'actioned',
    action: 'warning',
  },
  {
    button: 'Remove',
    title: 'Remove Content',
    message: 'Remove the reported message? This cannot be undone.',
    confirm: 'Remove',
    confirmStyle: 'destructive',
    status: 'actioned',
    action: 'content_removed',
  },
];

describe.each(CASES)('$button', c => {
  it('asks for confirmation first, dispatching nothing', async () => {
    const tree = await render();
    await pressText(tree.root, c.button);
    expect(alertSpy()).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alertSpy().mock.calls[0];
    expect(title).toBe(c.title);
    expect(message).toBe(c.message);
    expect(buttons.map((b: any) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      [c.confirm, c.confirmStyle],
    ]);
    expect(buttons[0].onPress).toBeUndefined();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it(`confirming marks the report ${c.status} / ${c.action}`, async () => {
    const tree = await render();
    await pressText(tree.root, c.button);
    await pressAlertButton(c.confirm);
    expect(reviewReport).toHaveBeenCalledTimes(1);
    expect(reviewReport).toHaveBeenCalledWith({
      reportId: 'r1',
      status: c.status,
      action: c.action,
      adminNotes: undefined,
    });
    expect(dispatchedTypes()).toEqual(['reports/reviewReport']);
    expect(banUser).not.toHaveBeenCalled();
  });

  it('reports success and goes back', async () => {
    const tree = await render();
    await pressText(tree.root, c.button);
    await pressAlertButton(c.confirm);
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Report updated',
      description: `Report has been marked as ${c.status}`,
      type: 'success',
    });
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('sends the trimmed admin notes', async () => {
    const tree = await render();
    await typeNotes(tree.root, '  fake decision notes \n');
    await pressText(tree.root, c.button);
    await pressAlertButton(c.confirm);
    expect(reviewReport).toHaveBeenCalledWith(
      expect.objectContaining({adminNotes: 'fake decision notes'}),
    );
  });

  it('sends undefined for whitespace-only notes', async () => {
    const tree = await render();
    await typeNotes(tree.root, '   ');
    await pressText(tree.root, c.button);
    await pressAlertButton(c.confirm);
    expect(reviewReport.mock.calls[0][0]).toHaveProperty(
      'adminNotes',
      undefined,
    );
  });

  it('sends prefilled notes unchanged', async () => {
    mockState.report = fakeReport({adminNotes: 'fake stored notes'});
    const tree = await render();
    await pressText(tree.root, c.button);
    await pressAlertButton(c.confirm);
    expect(reviewReport).toHaveBeenCalledWith(
      expect.objectContaining({adminNotes: 'fake stored notes'}),
    );
  });

  it('on failure shows the error and stays', async () => {
    mockState.failures['reports/reviewReport'] = 'fake rejection';
    const tree = await render();
    await pressText(tree.root, c.button);
    await pressAlertButton(c.confirm);
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Failed to update report',
      description: 'fake rejection',
      type: 'danger',
    });
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it.each([undefined, ''])(
    'on failure with error %p falls back to "Please try again"',
    async error => {
      mockState.failures['reports/reviewReport'] = error;
      const tree = await render();
      await pressText(tree.root, c.button);
      await pressAlertButton(c.confirm);
      expect(showMessage).toHaveBeenCalledWith(
        expect.objectContaining({description: 'Please try again'}),
      );
    },
  );
});

describe('Remove wording', () => {
  it('names the announcement content type', async () => {
    mockState.report = fakeReport({contentType: 'announcement'});
    const tree = await render();
    await pressText(tree.root, 'Remove');
    expect(alertSpy().mock.calls[0][1]).toBe(
      'Remove the reported announcement? This cannot be undone.',
    );
  });

  it('uses the route reportId of the loaded report', async () => {
    mockState.report = fakeReport({id: 'r1', groupId: 'g-doc'});
    const tree = await render();
    await pressText(tree.root, 'Remove');
    await pressAlertButton('Remove');
    expect(reviewReport.mock.calls[0][0].reportId).toBe('r1');
  });
});

describe('cancel', () => {
  it('the Cancel button has no handler, so nothing is dispatched', async () => {
    const tree = await render();
    await pressText(tree.root, 'Warn');
    const cancel = lastAlertButtons().find(b => b.text === 'Cancel');
    expect(cancel?.onPress).toBeUndefined();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(showMessage).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });
});

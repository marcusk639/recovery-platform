import type {ReactTestInstance} from 'react-test-renderer';
import {
  TreasuryModel,
  TreasuryReportService,
  act,
  alertSpy,
  deferred,
  flush,
  icons,
  logError,
  mockRouteParams,
  pressableOf,
  pressText,
  render,
  report,
  resetState,
  savedReport,
  setUp,
  spinners,
  startPress,
  textNode,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: Save Report, Share Text and Share as PDF.
setUp();

const save = TreasuryModel.saveReport as jest.Mock;
const shareText = TreasuryReportService.shareAsText as jest.Mock;
const sharePDF = TreasuryReportService.shareAsPDF as jest.Mock;

const button = (root: ReactTestInstance, icon: string) =>
  pressableOf(icons(root, icon)[0]);

describe('TreasuryReportScreen — Save Report', () => {
  it('saves the generated report with the current uid and confirms', async () => {
    const root = await render();
    await pressText(root, 'Save Report');
    expect(save.mock.calls).toEqual([[{...report(), createdBy: 'user1'}]]);
    expect(alertSpy().mock.calls).toEqual([
      ['Success', 'Report saved successfully'],
    ]);
  });

  it('saves an empty createdBy with no signed-in user', async () => {
    // Reachable only through a group whose admins list holds ''.
    resetState({currentUser: null, group: {id: 'g1', admins: ['']}});
    const root = await render();
    await pressText(root, 'Save Report');
    expect(save.mock.calls[0][0].createdBy).toBe('');
  });

  it('re-saves a saved report with its id and createdAt passed through', async () => {
    mockRouteParams.savedReportId = 'saved-1';
    const saved = savedReport({createdBy: 'someone-else'});
    (TreasuryModel.getSavedReports as jest.Mock).mockResolvedValue([saved]);
    const root = await render();
    await pressText(root, 'Save Report');
    expect(save.mock.calls).toEqual([[{...saved, createdBy: 'user1'}]]);
  });

  it('shows a spinner and disables Save while saving, then restores it', async () => {
    const pending = deferred();
    save.mockReturnValueOnce(pending.promise);
    const root = await render();
    await startPress(textNode(root, 'Save Report'));
    const saveButton = pressableOf(spinners(root)[0]);
    expect(saveButton.props.disabled).toBe(true);
    expect(spinners(root)[0].props).toMatchObject({
      size: 'small',
      color: '#1976D2',
    });
    expect(button(root, 'share-variant').props.disabled).toBe(false);
    await act(async () => {
      pending.resolve({});
      await flush();
    });
    expect(spinners(root)).toHaveLength(0);
    expect(button(root, 'content-save').props.disabled).toBe(false);
  });

  it('logs and alerts the error message when saving fails', async () => {
    const failure = new Error('Quota exceeded');
    save.mockRejectedValueOnce(failure);
    const root = await render();
    await pressText(root, 'Save Report');
    expect(logError).toHaveBeenCalledWith(failure, 'TreasuryReport.saveReport');
    expect(alertSpy().mock.calls).toEqual([['Error', 'Quota exceeded']]);
    expect(button(root, 'content-save').props.disabled).toBe(false);
  });

  it('alerts a generic message for a non-Error failure', async () => {
    save.mockRejectedValueOnce('nope');
    const root = await render();
    await pressText(root, 'Save Report');
    expect(logError).toHaveBeenCalledWith(
      new Error('nope'),
      'TreasuryReport.saveReport',
    );
    expect(alertSpy().mock.calls).toEqual([['Error', 'Failed to save report']]);
  });
});

describe('TreasuryReportScreen — Share Text', () => {
  it('shares the report with the route group name', async () => {
    mockRouteParams.groupName = 'Fake Group';
    const root = await render();
    await pressText(root, 'Share Text');
    expect(shareText.mock.calls).toEqual([[report(), 'Fake Group']]);
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it('disables both share buttons and spins the PDF one while sharing', async () => {
    const pending = deferred();
    shareText.mockReturnValueOnce(pending.promise);
    const root = await render();
    await startPress(textNode(root, 'Share Text'));
    expect(button(root, 'share-variant').props.disabled).toBe(true);
    expect(icons(root, 'file-pdf-box')).toHaveLength(0);
    const [spinner] = spinners(root);
    expect(spinner.props).toMatchObject({size: 'small', color: '#FFFFFF'});
    expect(pressableOf(spinner).props.disabled).toBe(true);
    expect(button(root, 'content-save').props.disabled).toBe(false);
    await act(async () => {
      pending.resolve(undefined);
      await flush();
    });
    expect(button(root, 'share-variant').props.disabled).toBe(false);
    expect(textNode(root, 'Share as PDF')).toBeTruthy();
  });

  it.each([
    [new Error('Share failed'), 'Share failed'],
    ['weird', 'Failed to share report'],
  ])('logs and alerts on failure (%p)', async (failure, message) => {
    shareText.mockRejectedValueOnce(failure);
    const root = await render();
    await startPress(textNode(root, 'Share Text'));
    expect(logError).toHaveBeenCalledWith(
      failure instanceof Error ? failure : new Error(String(failure)),
      'TreasuryReport.shareReport',
    );
    expect(alertSpy().mock.calls).toEqual([['Error', message]]);
    expect(button(root, 'share-variant').props.disabled).toBe(false);
  });

  it('logs but does not alert when the user dismisses the sheet', async () => {
    const dismissed = new Error('User did not share');
    shareText.mockRejectedValueOnce(dismissed);
    const root = await render();
    await pressText(root, 'Share Text');
    expect(logError).toHaveBeenCalledWith(
      dismissed,
      'TreasuryReport.shareReport',
    );
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(button(root, 'share-variant').props.disabled).toBe(false);
  });
});

describe('TreasuryReportScreen — Share as PDF', () => {
  it('shares the report, group name and treasurer display name', async () => {
    const root = await render();
    await pressText(root, 'Share as PDF');
    expect(sharePDF.mock.calls).toEqual([
      [report(), 'Test Group', 'Test Treasurer'],
    ]);
  });

  it.each([null, ''])(
    'passes undefined for a %p display name',
    async displayName => {
      resetState({currentUser: {uid: 'user1', displayName}});
      const root = await render();
      await pressText(root, 'Share as PDF');
      expect(sharePDF.mock.calls).toEqual([
        [report(), 'Test Group', undefined],
      ]);
    },
  );

  it('disables both share buttons while the PDF is made', async () => {
    const pending = deferred();
    sharePDF.mockReturnValueOnce(pending.promise);
    const root = await render();
    await startPress(textNode(root, 'Share as PDF'));
    expect(pressableOf(spinners(root)[0]).props.disabled).toBe(true);
    expect(button(root, 'share-variant').props.disabled).toBe(true);
    await act(async () => {
      pending.resolve(undefined);
      await flush();
    });
    expect(spinners(root)).toHaveLength(0);
    expect(button(root, 'file-pdf-box').props.disabled).toBe(false);
  });

  it.each([
    [new Error('PDF engine crashed'), 'PDF engine crashed'],
    [42, 'Failed to generate PDF'],
  ])('logs and alerts on failure (%p)', async (failure, message) => {
    sharePDF.mockRejectedValueOnce(failure);
    const root = await render();
    await startPress(textNode(root, 'Share as PDF'));
    expect(logError).toHaveBeenCalledWith(
      failure instanceof Error ? failure : new Error(String(failure)),
      'TreasuryReport.sharePDF',
    );
    expect(alertSpy().mock.calls).toEqual([['Error', message]]);
    expect(button(root, 'file-pdf-box').props.disabled).toBe(false);
  });

  it('does not alert when the user dismisses the sheet', async () => {
    sharePDF.mockRejectedValueOnce(new Error('User did not share'));
    const root = await render();
    await pressText(root, 'Share as PDF');
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledTimes(1);
  });
});

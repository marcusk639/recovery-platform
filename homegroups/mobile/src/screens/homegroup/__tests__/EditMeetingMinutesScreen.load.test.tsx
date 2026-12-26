/**
 * EditMeetingMinutesScreen: the loading state, the Firestore reads, how a
 * stored minutes record fills the form (including edge values), the
 * secretary prefill for new minutes, and load failures.
 */
import {
  RECORD,
  USER_ID,
  failNext,
  fullRecord,
  getOpLog,
  logger,
  render,
  renderPending,
  seedDoc,
  setCurrentUser,
  setUp,
  settle,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  has,
  input,
  inputs,
  isSpinning,
  switches,
  texts,
  treasuryInput,
  voteInputs,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

const values = (root: Parameters<typeof inputs>[0]) =>
  inputs(root).map(n => n.props.value);

describe('loading', () => {
  it('shows only a large spinner until the minutes read settles', async () => {
    const tree = renderPending();
    expect(isSpinning(tree.root)).toBe(true);
    expect(has(tree.root, 'edit-meeting-minutes-screen')).toBe(false);
    expect(inputs(tree.root)).toHaveLength(0);
    const spinner = tree.root.findAll(n => n.type === 'ActivityIndicator')[0];
    expect(spinner.props.size).toBe('large');

    await settle();
    expect(has(tree.root, 'edit-meeting-minutes-screen')).toBe(true);
    expect(isSpinning(tree.root)).toBe(false);
  });
});

describe('reads', () => {
  it('reads the minutes record, then the signed-in user when none exists', async () => {
    await render();
    expect(getOpLog()).toEqual([
      {op: 'get', path: RECORD},
      {op: 'get', path: `users/${USER_ID}`},
    ]);
  });

  it('reads only the minutes record when it exists', async () => {
    seedDoc(RECORD, fullRecord());
    await render();
    expect(getOpLog()).toEqual([{op: 'get', path: RECORD}]);
  });

  it('skips the user read when nobody is signed in', async () => {
    setCurrentUser(null);
    const tree = await render();
    expect(getOpLog()).toEqual([{op: 'get', path: RECORD}]);
    expect(input(tree.root, 'Secretary name').props.value).toBe('');
  });
});

describe('existing minutes fill the form', () => {
  it('copies every stored field into its input', async () => {
    seedDoc(RECORD, fullRecord());
    const tree = await render();
    const root = tree.root;

    expect(input(root, 'Chair name').props.value).toBe('Test Chair A');
    expect(input(root, 'Secretary name').props.value).toBe('Test Secretary B');
    expect(input(root, '0').props.value).toBe('12');
    expect(input(root, '7:32 PM').props.value).toBe('7:01 PM');
    expect(input(root, '8:15 PM').props.value).toBe('8:02 PM');
    expect(treasuryInput(root, 'opening').props.value).toBe('100.5');
    expect(treasuryInput(root, 'collection').props.value).toBe('20.25');
    expect(treasuryInput(root, 'expenses').props.value).toBe('5');
    expect(treasuryInput(root, 'closing').props.value).toBe('115.75');
    expect(treasuryInput(root, 'reserve').props.value).toBe('50');
    expect(input(root, 'Optional notes...').props.value).toBe(
      'Test treasury note',
    );
    expect(input(root, 'Title').props.value).toBe('Test Agenda 1');
    expect(input(root, 'Notes...').props.value).toBe('N1');
    expect(input(root, 'Topic').props.value).toBe('Test Topic 1');
    expect(voteInputs(root).map(n => n.props.value)).toEqual(['4', '1', '2']);
    expect(input(root, 'Location...').props.value).toBe('Test Room 2');
    expect(input(root, 'Any announcements...').props.value).toBe(
      'Test announcement',
    );
    expect(switches(root).map(s => s.props.value)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Item 1', 'Decision 1']),
    );
  });

  it('turns missing and zero values into the empty defaults', async () => {
    seedDoc(RECORD, {
      treasuryReport: {
        openingBalance: 0,
        collection7thTradition: 0,
        expenses: 0,
        closingBalance: 0,
        prudentReserve: 0,
      },
    });
    const tree = await render();
    const root = tree.root;

    expect(input(root, 'Chair name').props.value).toBe('');
    expect(input(root, 'Secretary name').props.value).toBe('');
    expect(input(root, '0').props.value).toBe('0');
    expect(input(root, '7:32 PM').props.value).toBe('');
    // A stored zero balance comes back blank.
    expect(
      ['opening', 'collection', 'expenses', 'closing', 'reserve'].map(
        w => treasuryInput(root, w as any).props.value,
      ),
    ).toEqual(['', '', '', '', '']);
    expect(input(root, 'Optional notes...').props.value).toBe('');
    // Quorum defaults off; prayers default on unless stored as false.
    expect(switches(root).map(s => s.props.value)).toEqual([false, true, true]);
    expect(texts(root)).not.toContain('Item 1');
    expect(texts(root)).not.toContain('Decision 1');
  });

  it('keeps the prayers on when stored as null or true', async () => {
    seedDoc(RECORD, {openingPrayer: null, closingPrayer: true});
    const tree = await render();
    expect(switches(tree.root).map(s => s.props.value)).toEqual([
      false,
      true,
      true,
    ]);
  });

  it('leaves the treasury fields blank when no report is stored', async () => {
    seedDoc(RECORD, {chair: 'Test Chair A'});
    const tree = await render();
    expect(input(tree.root, 'Chair name').props.value).toBe('Test Chair A');
    expect(inputs(tree.root).filter(n => n.props.placeholder === '0.00'))
      .toHaveLength(5);
    expect(
      inputs(tree.root)
        .filter(n => n.props.placeholder === '0.00')
        .map(n => n.props.value),
    ).toEqual(['', '', '', '', '']);
  });
});

describe('new minutes', () => {
  it("prefills the secretary with the signed-in user's display name", async () => {
    seedDoc(`users/${USER_ID}`, {displayName: 'Test Secretary C'});
    const tree = await render();
    expect(input(tree.root, 'Secretary name').props.value).toBe(
      'Test Secretary C',
    );
    expect(input(tree.root, 'Chair name').props.value).toBe('');
  });

  it('leaves the secretary blank when the user has no display name', async () => {
    seedDoc(`users/${USER_ID}`, {otherField: 'x'});
    const tree = await render();
    expect(input(tree.root, 'Secretary name').props.value).toBe('');
  });

  it('starts from the blank defaults', async () => {
    const tree = await render();
    expect(values(tree.root)).toEqual([
      '',
      '',
      '0',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    expect(switches(tree.root).map(s => s.props.value)).toEqual([
      false,
      true,
      true,
    ]);
  });
});

describe('load failures', () => {
  it('logs and shows the blank form when the minutes read fails', async () => {
    const err = new Error('boom');
    failNext('get', err, RECORD);
    const tree = await render();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      'Error loading existing minutes',
      err,
    );
    expect(has(tree.root, 'edit-meeting-minutes-screen')).toBe(true);
    expect(input(tree.root, 'Secretary name').props.value).toBe('');
    expect(getOpLog()).toEqual([{op: 'get', path: RECORD}]);
  });

  it('logs and shows the form when the user read fails', async () => {
    const err = new Error('user read');
    failNext('get', err, `users/${USER_ID}`);
    const tree = await render();
    expect(logger.error).toHaveBeenCalledWith(
      'Error loading existing minutes',
      err,
    );
    expect(has(tree.root, 'edit-meeting-minutes-screen')).toBe(true);
  });

  it('logs nothing on a successful load', async () => {
    seedDoc(RECORD, fullRecord());
    await render();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

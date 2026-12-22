import {
  act,
  alertCalls,
  failWith,
  fakeClock,
  flipSwitch,
  flush,
  fullUserData,
  hasText,
  inputProps,
  mockDispatch,
  mockPickerProps,
  press,
  render,
  resetState,
  setUp,
  STORED_RECOVERY_DATE,
  switchFor,
  texts,
  toggleEdit,
  typeInto,
  updateSobrietyDate,
  updateState,
} from './profileManagementHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;
const SELECT = 'Select your recovery date';
// Minutes behind UTC at the dates these suites use.
const OFFSET = new Date(2021, 5, 10).getTimezoneOffset();
const WEST = OFFSET > 0;
const EAST = OFFSET < 0;
const picker = () => mockPickerProps.current!;
const pick = async (date: Date | undefined) => {
  await act(async () => {
    picker().onSelect(date);
    await flush();
  });
};
const sobriety = (root: Root) => texts(root).find(t => t.endsWith('sobriety'));

describe('ProfileManagementScreen — recovery date editor', () => {
  beforeEach(() => resetState({userData: fullUserData()}));

  it('shows the stored date, Clear and Save while editing', async () => {
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    expect(hasText(root, 'March 15, 2020')).toBe(true);
    expect(hasText(root, 'Clear Date')).toBe(true);
    expect(hasText(root, 'Save Date')).toBe(true);
    expect(
      hasText(
        root,
        'This is used for calculating sobriety time and for optional celebrations.',
      ),
    ).toBe(true);
    expect(sobriety(root)).toBeUndefined();
  });

  it('opens the picker at the stored date, capped at now', async () => {
    fakeClock('2024-06-01T12:00:00.000Z');
    const root = await render();
    expect(picker().visible).toBe(false);
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'March 15, 2020');
    expect(picker().visible).toBe(true);
    expect(picker().initialDate).toEqual(new Date(STORED_RECOVERY_DATE));
    expect(picker().maxDate).toEqual(new Date('2024-06-01T12:00:00.000Z'));
  });

  it('opens the picker at now when no date is stored', async () => {
    fakeClock('2024-06-01T12:00:00.000Z');
    resetState({userData: {id: 'user1'}});
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    expect(hasText(root, 'Clear Date')).toBe(false);
    await press(root, SELECT);
    expect(picker().initialDate).toEqual(new Date('2024-06-01T12:00:00.000Z'));
  });

  it('stores the picked day as its UTC date and saves it', async () => {
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'March 15, 2020');
    await pick(new Date('2021-06-10T12:00:00.000Z'));
    expect(picker().visible).toBe(false);
    // Bug kept: the stored UTC date displays in local time (see below).
    expect(hasText(root, WEST ? 'June 9, 2021' : 'June 10, 2021')).toBe(true);
    expect(picker().initialDate).toEqual(new Date('2021-06-10'));
    await press(root, 'Save Date');
    expect(updateSobrietyDate).toHaveBeenCalledWith({
      date: new Date('2021-06-10'),
    });
    expect(hasText(root, 'Save Date')).toBe(false);
    expect(alertCalls()).toEqual([]);
  });

  it('closes the picker without a change on dismiss or an empty pick', async () => {
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'March 15, 2020');
    await pick(undefined);
    expect(picker().visible).toBe(false);
    await press(root, 'March 15, 2020');
    await act(async () => picker().onClose());
    expect(picker().visible).toBe(false);
    expect(hasText(root, 'March 15, 2020')).toBe(true);
  });

  it('clears the date and saves null', async () => {
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'Clear Date');
    expect(hasText(root, SELECT)).toBe(true);
    expect(hasText(root, 'Clear Date')).toBe(false);
    await press(root, 'Save Date');
    expect(updateSobrietyDate).toHaveBeenCalledWith({date: null});
  });

  it('saves the stored date unchanged as a Date', async () => {
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'Save Date');
    expect(updateSobrietyDate).toHaveBeenCalledWith({
      date: new Date(STORED_RECOVERY_DATE),
    });
  });

  it('alerts and stays open when the save fails', async () => {
    mockDispatch.mockReturnValueOnce(failWith(new Error('Denied')));
    mockDispatch.mockReturnValueOnce(failWith('plain'));
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'Save Date');
    await press(root, 'Save Date');
    expect(alertCalls()).toEqual([
      ['Error', 'Denied'],
      ['Error', 'Failed to update recovery date. Please try again.'],
    ]);
    expect(hasText(root, 'Save Date')).toBe(true);
  });

  // Bug kept: a malformed stored date shows "Invalid Date" and "NaN days".
  it('shows a malformed stored date as invalid and refuses to save it', async () => {
    resetState({userData: {id: 'user1', sobrietyStartDate: 'not-a-date'}});
    const root = await render();
    expect(hasText(root, 'Invalid Date')).toBe(true);
    expect(sobriety(root)).toBe('NaN days of sobriety');
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'Save Date');
    expect(updateSobrietyDate).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([['Error', 'Invalid date selected.']]);
  });
});

// Jest's VM context ignores a runtime TZ change, so these pin the behavior for
// whatever zone the run uses: CI and a US laptop take different branches.
describe('ProfileManagementScreen — time zones (bugs kept)', () => {
  // A date-only value parses as UTC midnight, then displays in local time.
  it('shows a date-only value a day early west of UTC', async () => {
    resetState({userData: {id: 'user1', sobrietyStartDate: '2020-03-15'}});
    const root = await render();
    expect(hasText(root, WEST ? 'March 14, 2020' : 'March 15, 2020')).toBe(
      true,
    );
  });

  // The picked local day is stored as its UTC date: a late-evening pick west
  // of UTC saves the next day, an early-morning one east of UTC the previous.
  it('stores the UTC day of a local pick', async () => {
    resetState({userData: {id: 'user1'}});
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, SELECT);
    await pick(new Date(2021, 5, 10, 23, 30));
    await press(root, 'Save Date');
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'Clear Date');
    await press(root, SELECT);
    await pick(new Date(2021, 5, 10, 0, 30));
    await press(root, 'Save Date');
    expect((updateSobrietyDate as jest.Mock).mock.calls).toEqual([
      [{date: new Date(WEST ? '2021-06-11' : '2021-06-10')}],
      [{date: new Date(EAST ? '2021-06-09' : '2021-06-10')}],
    ]);
  });
});

describe('ProfileManagementScreen — sobriety time', () => {
  const at = async (start: string) => {
    resetState({userData: {id: 'user1', sobrietyStartDate: start}});
    return sobriety(await render());
  };
  beforeEach(() => fakeClock('2024-06-01T12:00:00.000Z'));

  it.each([
    ['2024-06-01T12:00:00.000Z', '0 days of sobriety'],
    ['2024-05-31T12:00:00.000Z', '1 day of sobriety'],
    ['2024-05-02T12:00:00.000Z', '1 month of sobriety'],
    // Bug kept: the day figure is total days mod 30.
    ['2023-06-02T12:00:00.000Z', '1 year, 5 days of sobriety'],
    ['2022-05-01T12:00:00.000Z', '2 years, 1 month, 12 days of sobriety'],
    // Bug kept: a future date counts as time sober.
    ['2024-06-03T12:00:00.000Z', '2 days of sobriety'],
  ])('reads %s as "%s"', async (start, expected) => {
    expect(await at(start)).toBe(expected);
  });
});

describe('ProfileManagementScreen — store updates (bugs kept)', () => {
  beforeEach(() => resetState({userData: fullUserData()}));

  it('overwrites an open draft when the user document changes', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, 'Your name or nickname', 'Draft');
    await updateState({userData: {...fullUserData(), displayName: 'Server'}});
    expect(inputProps(root, 'Your name or nickname').value).toBe('Server');
  });

  it('overwrites unsaved switches when the user document changes', async () => {
    const root = await render();
    await flipSwitch(root, 'Meeting Reminders', true);
    await updateState({userData: {...fullUserData()}});
    expect(switchFor(root, 'Meeting Reminders').props.value).toBe(false);
  });

  it('never turns the initial-only switch back off', async () => {
    resetState({userData: {id: 'user1', displayName: 'S.'}});
    const root = await render();
    await updateState({userData: {id: 'user1', displayName: 'Sam'}});
    await toggleEdit(root, 'Display Name');
    expect(switchFor(root, 'Use first initial only').props.value).toBe(true);
  });

  it('shows Add Photo when the new document has no photo', async () => {
    const root = await render();
    await updateState({userData: {...fullUserData(), photoURL: undefined}});
    expect(hasText(root, 'Add Photo')).toBe(true);
  });
});

import {
  byTestID,
  fakeClock,
  fetchUserData,
  inputValue,
  mockChildProps,
  press,
  render,
  resetState,
  setUp,
  texts,
  toggleEdit,
  typeInto,
  updateState,
} from './profileScreenHarness';

// Characterization tests: pin how ProfileScreen reacts when Redux state
// changes after mount (the effects' dependency lists).
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const NAME = 'Your name';
const PHONE = 'Your phone number';
const picker = () => mockChildProps.DatePicker;
const fieldValue = (root: Root, title: string) => {
  const all = texts(root);
  return all[all.indexOf(title) + 2];
};

describe('ProfileScreen — user data changes after mount', () => {
  it('re-renders the new name, email, phone and date', async () => {
    const root = await render();
    await updateState({
      userData: {
        id: 'user1',
        displayName: 'Alex B.',
        email: 'alex@test.com',
        phoneNumber: '5559876543',
        sobrietyStartDate: '2021-06-01T12:00:00.000Z',
      },
    });
    expect(texts(byTestID(root, 'profile-display-name')[0])).toEqual([
      'Alex B.',
    ]);
    expect(texts(byTestID(root, 'profile-email')[0])).toEqual([
      'alex@test.com',
    ]);
    expect(fieldValue(root, 'Phone Number')).toBe('(555) 987-6543');
    expect(fieldValue(root, 'Sobriety Date')).toBe('June 1, 2021');
  });
});

describe('ProfileScreen — refetching after mount', () => {
  it('refetches when the auth status falls back to idle', async () => {
    await render();
    expect(fetchUserData).not.toHaveBeenCalled();
    await updateState({authStatus: 'idle'});
    expect(fetchUserData).toHaveBeenCalledTimes(1);
    expect(fetchUserData).toHaveBeenCalledWith('user1');
  });

  it('fetches for a newly signed-in user without data', async () => {
    await render();
    await updateState({user: {uid: 'user2'}, userData: null});
    expect(fetchUserData).toHaveBeenCalledWith('user2');
  });

  it('fetches again when the loaded data disappears', async () => {
    await render();
    await updateState({userData: null});
    expect(fetchUserData).toHaveBeenCalledWith('user1');
  });
});

describe('ProfileScreen — drafts re-sync from Redux', () => {
  it('replaces an open name draft with newly loaded data', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME, 'Draft');
    await updateState({userData: {id: 'user1', displayName: 'Alex B.'}});
    expect(inputValue(root, NAME)).toBe('Alex B.');
  });

  // Known bug, kept: any auth status change wipes an in-progress edit.
  it('resets an open name draft when only the auth status changes', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME, 'Draft');
    await updateState({authStatus: 'loading'});
    expect(inputValue(root, NAME)).toBe('Sam T.');
  });

  it('resets an open phone draft when only the Redux user changes', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await typeInto(root, PHONE, '123');
    await updateState({user: {uid: 'user1', phoneNumber: '+15550001111'}});
    expect(inputValue(root, PHONE)).toBe('+15550001111');
  });

  it('keeps the drafts when the data disappears', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME, 'Draft');
    await updateState({userData: null});
    expect(inputValue(root, NAME)).toBe('Draft');
  });
});

describe('ProfileScreen — picker date re-syncs from Redux', () => {
  const OPENED = '2026-12-08T09:00:00.000Z';
  const LATER = '2026-12-08T10:30:00.000Z';

  it('follows a newly stored sobriety date', async () => {
    resetState({userData: {id: 'user1', sobrietyStartDate: null}});
    await render();
    await updateState({
      userData: {id: 'user1', sobrietyStartDate: '2021-06-01T12:00:00.000Z'},
    });
    expect(picker().date).toEqual(new Date('2021-06-01T12:00:00.000Z'));
  });

  it.each([
    ['the auth status', {authStatus: 'loading'}],
    ['the Redux user', {user: {uid: 'user1'}}],
  ])('drops the opening moment when %s changes', async (_label, change) => {
    fakeClock(OPENED);
    resetState({userData: {id: 'user1', sobrietyStartDate: null}});
    const root = await render();
    await toggleEdit(root, 'Sobriety Date');
    await press(root, 'Select Sobriety Date');
    expect(picker().date).toEqual(new Date(OPENED));
    jest.setSystemTime(new Date(LATER));
    await updateState(change);
    // The re-sync clears the stamp, so the picker falls back to "now".
    expect(picker().date).toEqual(new Date(LATER));
  });
});

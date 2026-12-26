/**
 * EditMeetingInstanceScreen: the check-in window (scheduled time +/- 30
 * minutes, inclusive), the attendance read, the checkInToMeeting callable and
 * its outcomes, and the attendee-count line.
 */
import {
  act,
  alertCalls,
  byTestID,
  deferred,
  failNext,
  flipSwitch,
  flush,
  getOpLog,
  has,
  logger,
  makeInstance,
  pressableOf,
  pressID,
  render,
  rerender,
  SCHEDULED,
  seedCall,
  seedDoc,
  setCurrentUser,
  setInstance,
  setNow,
  setUp,
  texts,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

const MIN = 60 * 1000;
const at = (offsetMs: number) =>
  new Date(new Date(SCHEDULED).getTime() + offsetMs);
const inWindow = () => setNow(at(-10 * MIN));
const button = (root: any) => pressableOf(byTestID(root, 'check-in-button')[0]);
const iconName = (root: any) =>
  button(root).findAll((n: any) => n.type === 'Icon')[0]?.props.name;
const calls = () => getOpLog().filter(e => e.op === 'call');

describe('the check-in window', () => {
  it.each([
    ['exactly 30 minutes before', -30 * MIN, true],
    ['1 ms before the window opens', -30 * MIN - 1, false],
    ['at the scheduled time', 0, true],
    ['exactly 30 minutes after', 30 * MIN, true],
    ['1 ms after the window closes', 30 * MIN + 1, false],
    ['a day before', -24 * 60 * MIN, false],
  ])('%s: shown %p', async (_label, offset, shown) => {
    setNow(at(offset));
    const tree = await render();

    expect(has(tree.root, 'check-in-button')).toBe(shown);
    expect(texts(tree.root).includes('Be the first to check in!')).toBe(shown);
  });

  it('is hidden for a cancelled instance', async () => {
    inWindow();
    setInstance(makeInstance({isCancelled: true}));
    const tree = await render();

    expect(has(tree.root, 'check-in-button')).toBe(false);
  });

  it('stays shown after the Cancel switch is flipped but not saved', async () => {
    inWindow();
    const tree = await render();
    await flipSwitch(tree.root, 'Cancel This Meeting', true);

    expect(has(tree.root, 'check-in-button')).toBe(true);
  });

  it('is not re-checked when the clock moves into the window', async () => {
    setNow(at(-31 * MIN));
    const tree = await render();
    setNow(at(-10 * MIN));
    await rerender(tree);

    expect(has(tree.root, 'check-in-button')).toBe(false);
  });

  it('is re-checked when the store hands a new scheduledAt', async () => {
    setNow(at(-31 * MIN));
    const tree = await render();
    setNow(at(-10 * MIN));
    setInstance(makeInstance({scheduledAt: new Date(SCHEDULED)}));
    await rerender(tree);

    expect(has(tree.root, 'check-in-button')).toBe(true);
  });

  it('sits after Save with the count line under it', async () => {
    inWindow();
    const tree = await render();

    expect(texts(tree.root).slice(-3)).toEqual([
      'Save Changes',
      "I'm Here",
      'Be the first to check in!',
    ]);
    expect(iconName(tree.root)).toBe('hand-wave');
    expect(button(tree.root).props.disabled).toBe(false);
  });
});

describe('the attendee count line', () => {
  it.each([
    [undefined, 'Be the first to check in!'],
    [0, 'Be the first to check in!'],
    [1, '1 member(s) checked in'],
    [7, '7 member(s) checked in'],
  ])('reads %p as %p', async (attendeeCount, line) => {
    inWindow();
    setInstance(makeInstance({attendeeCount}));
    const tree = await render();

    expect(texts(tree.root).at(-1)).toBe(line);
  });
});

describe('the attendance read', () => {
  it("reads the user's own attendance doc for the instance, even outside the window", async () => {
    await render();

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1/meetingAttendance/i1'},
    ]);
  });

  it("keys the read by the stored instance's id", async () => {
    setInstance(makeInstance({id: 'doc-x'}));
    await render();

    expect(getOpLog()[0].path).toBe('users/u1/meetingAttendance/doc-x');
  });

  it('shows an existing check-in as done and disabled', async () => {
    inWindow();
    seedDoc('users/u1/meetingAttendance/i1', {at: 1});
    const tree = await render();

    expect(texts(button(tree.root))).toEqual(['Checked In!']);
    expect(iconName(tree.root)).toBe('check-circle');
    expect(button(tree.root).props.disabled).toBe(true);
  });

  it('treats a failed read as not checked in', async () => {
    inWindow();
    failNext('get', new Error('offline'), 'users/u1/meetingAttendance/i1');
    const tree = await render();

    expect(texts(button(tree.root))).toEqual(["I'm Here"]);
  });

  it('skips the read when signed out', async () => {
    setCurrentUser(null);
    await render();

    expect(getOpLog()).toEqual([]);
  });
});

describe('pressing check in', () => {
  beforeEach(inWindow);

  it('calls checkInToMeeting with the route ids and reports the count', async () => {
    seedCall('checkInToMeeting', {
      success: true,
      attendeeCount: 3,
      alreadyCheckedIn: false,
    });
    const tree = await render();
    await pressID(tree.root, 'check-in-button');

    expect(calls()).toEqual([
      {
        op: 'call',
        path: 'checkInToMeeting',
        data: {instanceId: 'i1', groupId: 'g1'},
      },
    ]);
    expect(alertCalls()).toEqual([
      ['Checked In!', "You're checked in. 3 member(s) attending."],
    ]);
    expect(texts(button(tree.root))).toEqual(['Checked In!']);
    expect(iconName(tree.root)).toBe('check-circle');
    expect(button(tree.root).props.disabled).toBe(true);
    expect(texts(tree.root).at(-1)).toBe('Be the first to check in!');
  });

  it('alerts an earlier check-in and leaves the button enabled', async () => {
    seedCall('checkInToMeeting', {
      success: true,
      attendeeCount: 3,
      alreadyCheckedIn: true,
    });
    const tree = await render();
    await pressID(tree.root, 'check-in-button');

    expect(alertCalls()).toEqual([
      ['Already Checked In', 'You have already checked in to this meeting.'],
    ]);
    expect(texts(button(tree.root))).toEqual(["I'm Here"]);
    expect(button(tree.root).props.disabled).toBe(false);
  });

  it("alerts the error's message, logs it, and re-enables the button", async () => {
    const err = new Error('not a member');
    failNext('call', err, 'checkInToMeeting');
    const tree = await render();
    await pressID(tree.root, 'check-in-button');

    expect(alertCalls()).toEqual([['Check-In Failed', 'not a member']]);
    expect(logger.error).toHaveBeenCalledWith('Check-in error', err);
    expect(texts(button(tree.root))).toEqual(["I'm Here"]);
    expect(button(tree.root).props.disabled).toBe(false);
  });

  it('alerts the fallback for an error without a message', async () => {
    failNext('call', {code: 'internal'}, 'checkInToMeeting');
    const tree = await render();
    await pressID(tree.root, 'check-in-button');

    expect(alertCalls()).toEqual([
      ['Check-In Failed', 'Unable to check in. Please try again.'],
    ]);
  });

  it('refuses when signed out, without calling', async () => {
    setCurrentUser(null);
    const tree = await render();
    await pressID(tree.root, 'check-in-button');

    expect(alertCalls()).toEqual([
      ['Error', 'You must be signed in to check in.'],
    ]);
    expect(calls()).toEqual([]);
  });

  it('shows a spinner and disables the button while the call is in flight', async () => {
    const pending = deferred<{data: unknown}>();
    const functions = require('@react-native-firebase/functions');
    jest
      .spyOn(functions, 'httpsCallable')
      .mockReturnValue(() => pending.promise);
    const tree = await render();
    let done!: Promise<void>;
    await act(async () => {
      done = button(tree.root).props.onPress();
      await flush();
    });

    expect(button(tree.root).props.disabled).toBe(true);
    expect(texts(button(tree.root))).toEqual([]);
    expect(
      button(tree.root).findAll((n: any) => n.type === 'ActivityIndicator')[0]
        .props.color,
    ).toBe('#FFFFFF');

    await act(async () => {
      pending.resolve({data: {attendeeCount: 1, alreadyCheckedIn: false}});
      await done;
      await flush();
    });
    expect(texts(button(tree.root))).toEqual(['Checked In!']);
  });
});

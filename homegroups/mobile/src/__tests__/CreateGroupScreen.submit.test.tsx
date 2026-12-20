import {createHash} from 'crypto';
import {
  act,
  alertCalls,
  callProp,
  createGroup,
  fakeClock,
  fillMeeting,
  flipSwitch,
  lastProps,
  mockCreatePaymentMethod,
  mockDispatch,
  mockNavigate,
  mockRoute,
  next,
  pickLocation,
  press,
  render,
  setUp,
  submit,
  submitted,
  toStep2,
  toStep4,
  typeInto,
} from './createGroupHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;

const NOW = '2026-06-01T15:00:00.000Z';

const MEETING = {
  id: '',
  name: 'Serenity',
  day: 'monday',
  time: '7:00 PM',
  format: 'Open Discussion',
  online: false,
  location: 'Hall',
  address: '1 Elm Street',
  city: 'Springfield',
  state: 'IL',
  zip: '62704',
  link: '',
  type: 'AA',
  lat: 39.78,
  lng: -89.65,
};

const sha24 = (s: string) =>
  createHash('sha1').update(s).digest('hex').substring(0, 24);

describe('CreateGroupScreen — creating the group', () => {
  it('creates a card payment method, then dispatches createGroup', async () => {
    fakeClock(NOW);
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
    expect(mockCreatePaymentMethod).toHaveBeenCalledWith({
      paymentMethodType: 'Card',
      paymentMethodData: {billingDetails: {}},
    });
    expect(createGroup).toHaveBeenCalledTimes(1);
    const arg = submitted();
    expect(Object.keys(arg).sort()).toEqual([
      'attemptId',
      'groupData',
      'meetings',
      'onSuccess',
      'paymentMethodId',
    ]);
    expect(arg.attemptId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(arg.paymentMethodId).toBe('pm_1');
    expect(arg.meetings).toEqual([MEETING]);
    expect(arg.groupData).toEqual({
      name: 'Serenity',
      description: 'A friendly group',
      type: 'AA',
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
      memberCount: 1,
      admins: ['user1'],
      location: 'Hall',
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      lat: 39.78,
      lng: -89.65,
      meetings: [MEETING],
    });
    expect(arg.groupData.meetings).toBe(arg.meetings);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'groups/create',
      payload: arg,
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([]);
  });

  it('uses the custom group location and its coordinates', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await flipSwitch(root, 'Set specific group location', true);
    await pickLocation({
      address: '7 Main Street',
      city: 'Ogdenville',
      state: 'OR',
      zip: '97001',
      placeName: 'Grace Church',
      latitude: 45,
      longitude: -122,
    });
    await next(root);
    await submit(root);
    expect(submitted().groupData).toMatchObject({
      location: 'Grace Church',
      address: '7 Main Street',
      city: 'Ogdenville',
      state: 'OR',
      zip: '97001',
      lat: 45,
      lng: -122,
    });
  });

  it('leaves out custom coordinates unless both are set', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await flipSwitch(root, 'Set specific group location', true);
    await typeInto(root, 'Enter location name', 'Our Room');
    await pickLocation({address: '7 Main Street', latitude: 45});
    await next(root);
    await submit(root);
    const {groupData} = submitted();
    expect(groupData).toMatchObject({
      location: 'Our Room',
      address: '7 Main Street',
      city: '',
      state: '',
      zip: '',
    });
    expect(groupData).not.toHaveProperty('lat');
    expect(groupData).not.toHaveProperty('lng');
  });

  // Bug kept: an online first meeting gives the group an empty location.
  it('takes an online first meeting as the group location', async () => {
    const root = await render();
    await toStep2(root);
    await press(root, 'No');
    await typeInto(root, 'Enter online meeting link', 'https://zoom.test/1');
    await callProp('DayPicker', 'onSelectDay', 'monday');
    await callProp('TimePicker', 'onSelectTime', '7:00 PM');
    await next(root);
    await next(root);
    await submit(root);
    const {groupData} = submitted();
    expect(groupData).toMatchObject({
      location: '',
      address: '',
      city: '',
      state: '',
      zip: '',
    });
    expect(groupData).not.toHaveProperty('lat');
  });

  it('sends a saved custom type, also on the default meeting', async () => {
    const root = await render();
    await press(root, 'Custom');
    await typeInto(root, 'Enter custom group type', 'Peer');
    await press(root, 'Save');
    await toStep4(root);
    await submit(root);
    expect(submitted().groupData.type).toBe('Peer');
    // The default meeting took the type when step 2 opened.
    expect(submitted().meetings[0].type).toBe('Peer');
  });

  it('ignores a custom type typed but never saved', async () => {
    const root = await render();
    await press(root, 'Custom');
    await typeInto(root, 'Enter custom group type', 'Unsaved');
    await toStep4(root);
    await submit(root);
    expect(submitted().groupData.type).toBe('AA');
  });

  it('never sends the founded date', async () => {
    const root = await render();
    await act(async () => {
      lastProps('DatePicker').onSelect(new Date('2019-05-01T00:00:00.000Z'));
    });
    await toStep4(root);
    await submit(root);
    expect(JSON.stringify(submitted())).not.toContain('2019-05-01');
  });

  // Bug kept: every added meeting gets the same id, hashed from the group
  // name and meeting 1's day and time; meeting 1 keeps an empty id.
  it('gives added meetings one shared id', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await press(root, '+');
    await press(root, '+');
    await next(root);
    await next(root);
    await submit(root);
    const ids = submitted().meetings.map((m: {id: string}) => m.id);
    const hash = sha24('Serenity|monday|7:00 PM|||||');
    expect(ids).toEqual(['', hash, hash]);
    expect(submitted().meetings[2]).toEqual({
      ...MEETING,
      id: hash,
      lat: undefined,
      lng: undefined,
    });
  });

  it('keeps a route meeting id, or hashes the meeting without one', async () => {
    const meeting = {
      name: 'Noon Hope',
      type: 'NA',
      day: 'tuesday',
      time: '12:00 PM',
      online: false,
      location: 'Library',
      address: '5 Oak Road',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      format: 'Step Study',
    };
    mockRoute.params = {meeting: {...meeting, id: 'm1'}};
    let root: Root = await render();
    await next(root);
    await next(root);
    await next(root);
    await submit(root);
    expect(submitted().meetings).toEqual([
      {
        id: 'm1',
        name: 'Noon Hope',
        day: 'tuesday',
        time: '12:00 PM',
        format: 'Step Study',
        online: false,
        location: 'Library',
        address: '5 Oak Road',
        city: 'Springfield',
        state: 'IL',
        zip: '62704',
        link: '',
        type: 'NA',
        country: 'USA',
      },
    ]);
    expect(submitted().groupData).toMatchObject({
      name: 'Noon Hope Group',
      description: 'A recovery group that meets at Noon Hope',
      type: 'NA',
      location: 'Library',
    });

    mockRoute.params = {meeting};
    root = await render();
    await next(root);
    await next(root);
    await next(root);
    await submit(root);
    expect(submitted().meetings[0].id).toBe(
      sha24('Noon Hope|tuesday|12:00 PM||Springfield|IL|62704|'),
    );
  });
});

import {
  callProp,
  inputProps,
  lastProps,
  mockRoute,
  next,
  pickLocation,
  press,
  render,
  setUp,
  submit,
  submitted,
  toStep2,
  typeInto,
} from './createGroupHarness';

// Pins what a place picked in a meeting's LocationPicker writes into the
// meeting, read back from the createGroup payload.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

async function meetingStep(locationName = 'Hall'): Promise<Root> {
  const root = await render();
  await toStep2(root);
  await callProp('DayPicker', 'onSelectDay', 'monday');
  await callProp('TimePicker', 'onSelectTime', '7:00 PM');
  if (locationName) {
    await typeInto(root, 'Enter location name', locationName);
  }
  return root;
}

async function submittedMeeting(root: Root) {
  await next(root);
  await next(root);
  await submit(root);
  return submitted().meetings[0];
}

const BASE = {
  id: '',
  name: 'Serenity',
  day: 'monday',
  time: '7:00 PM',
  format: 'Open Discussion',
  online: false,
  location: 'Hall',
  link: '',
  type: 'AA',
};

describe('CreateGroupScreen — a picked meeting place', () => {
  it('takes the address parts and coordinates the picker gives', async () => {
    const root = await meetingStep();
    await pickLocation({
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      latitude: 39.78,
      longitude: -89.65,
    });
    expect(lastProps('LocationPicker').initialAddress).toBe('1 Elm Street');
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      lat: 39.78,
      lng: -89.65,
    });
  });

  it('parses city, state and zip out of a bare address', async () => {
    const root = await meetingStep();
    await pickLocation({address: '123 Main St, Springfield, IL 62704, USA'});
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: '123 Main St, Springfield, IL 62704, USA',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
    });
  });

  it('keeps a first part with a street word as the street', async () => {
    const root = await meetingStep();
    await pickLocation({address: '12 Oak Avenue, Springfield, IL 62704'});
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: '12 Oak Avenue, Springfield, IL 62704',
      street: '12 Oak Avenue',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
    });
  });

  // Bug kept: a state written out in full matches no "XX 12345" pattern, so
  // its first word becomes the state and the zip is dropped.
  it('takes the first word of a spelled-out state and drops the zip', async () => {
    const root = await meetingStep();
    await pickLocation({address: '1 Elm Street, Springfield, New York 10001'});
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: '1 Elm Street, Springfield, New York 10001',
      street: '1 Elm Street',
      city: 'Springfield',
      state: 'New',
      zip: '',
    });
  });

  it('keeps a given city and state while parsing the missing zip', async () => {
    const root = await meetingStep();
    await pickLocation({
      address: '1 Elm Street, Shelbyville, KY 40065',
      city: 'Springfield',
      state: 'IL',
    });
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: '1 Elm Street, Shelbyville, KY 40065',
      street: '1 Elm Street',
      city: 'Springfield',
      state: '',
      zip: '40065',
    });
  });

  it('uses a given state and zip when the address has two parts', async () => {
    const root = await meetingStep();
    await pickLocation({
      address: 'Springfield, USA',
      state: 'IL',
      zip: '62704',
    });
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: 'Springfield, USA',
      city: 'USA',
      state: 'IL',
      zip: '62704',
    });
  });

  it('treats a one-part address as the city', async () => {
    const root = await meetingStep();
    await pickLocation({address: 'Springfield', state: 'IL'});
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: 'Springfield',
      city: 'Springfield',
      state: '',
      zip: '',
    });
  });

  it('blanks the address but keeps given parts when the picker gives no address', async () => {
    const root = await meetingStep();
    await pickLocation({city: 'Springfield', state: 'IL', zip: '62704'});
    expect(lastProps('LocationPicker').initialAddress).toBe('');
    // Meeting 1 now fails validation, so finish on a complete meeting 2:
    // Next checks only the meeting on screen.
    await press(root, '+');
    await pickLocation({address: '2 Pine Road'});
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: '',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
    });
  });

  // Bug kept: zero coordinates count as missing.
  it('drops a zero latitude or longitude', async () => {
    const root = await meetingStep();
    await pickLocation({
      ...{address: '1 Elm Street'},
      latitude: 0,
      longitude: 5,
    });
    const meeting = await submittedMeeting(root);
    expect(meeting).not.toHaveProperty('lat');
    expect(meeting.lng).toBe(5);
  });

  it('fills an empty location name and a missing country from the place', async () => {
    const root = await meetingStep('');
    await pickLocation({
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      placeName: 'Grace Church',
      country: 'United States',
    });
    expect(inputProps(root, 'Enter location name').value).toBe('Grace Church');
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      location: 'Grace Church',
      country: 'United States',
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
    });
  });

  it('keeps a typed location name and a route meeting country', async () => {
    mockRoute.params = {
      meeting: {
        id: 'm1',
        name: 'Noon Hope',
        type: 'NA',
        day: 'monday',
        time: '7:00 PM',
        online: false,
        location: 'Library',
      },
    };
    const root = await render();
    await next(root);
    await pickLocation({
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      placeName: 'Grace Church',
      country: 'Canada',
    });
    const meeting = await submittedMeeting(root);
    expect(meeting.location).toBe('Library');
    expect(meeting.country).toBe('USA');
  });

  // Bug kept: the follow-up check 200 ms after a pick reads the meeting as
  // it was before the pick. When that older meeting had a street but no
  // address, the check writes the older meeting back, undoing the new pick.
  it('reverts a pick when the meeting before it had a street but no address', async () => {
    const root = await meetingStep();
    await pickLocation({address: 'Main Street, Springfield'});
    await pickLocation({city: 'Shelbyville'});
    await pickLocation({
      address: '9 Oak Road',
      city: 'Capital City',
      state: 'OR',
      zip: '97000',
    });
    expect(await submittedMeeting(root)).toEqual({
      ...BASE,
      address: 'Main Street',
      street: 'Main Street',
      city: 'Shelbyville',
      state: '',
      zip: '',
    });
  });
});

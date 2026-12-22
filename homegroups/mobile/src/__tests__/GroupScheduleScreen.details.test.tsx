import type {ReactTestInstance} from 'react-test-renderer';
import {
  Linking,
  act,
  press,
  byTestID,
  has,
  meeting,
  pressID,
  render,
  resetState,
  setUp,
  strayChildren,
  textNode,
  texts,
} from './groupScheduleHarness';

// Characterization tests: pin the meeting details modal: its fields, address
// lines, join link and directions.
setUp();

/** Renders the screen with one meeting and opens its details. */
async function openDetails(fields: Record<string, unknown> = {}) {
  resetState({meetings: [meeting(fields)]});
  const root = (await render()).root;
  await pressID(root, `meeting-item-${fields.id ?? 'm1'}`);
  return root;
}

/** The inner sheet of the open modal. */
const sheet = (root: ReactTestInstance, id = 'm1') =>
  byTestID(root, `meeting-details-modal-${id}`).find(n => n.type === 'View')!;

const value = (root: ReactTestInstance, label: string) => {
  let section = textNode(root, label).parent!;
  while (section.type !== 'View') {
    section = section.parent!;
  }
  return texts(section).slice(1);
};

describe('GroupScheduleScreen — details modal', () => {
  it('opens on a row press with the name, time, location and type', async () => {
    const root = await openDetails({
      location: 'St. Mark',
      address: '1 Main St',
      city: 'Springfield',
      state: 'IL',
      zip: '62701',
    });
    expect(texts(sheet(root))).toEqual([
      'Meeting Details',
      '✕',
      'Tuesday Night Group',
      'Time:',
      'Tuesday at 7:30 PM',
      'Location:',
      'St. Mark',
      '1 Main St\nSpringfield, IL, 62701',
      'Type:',
      'Open',
    ]);
  });

  it('is visible with a testID on both the modal and the sheet', async () => {
    const root = await openDetails();
    const tagged = byTestID(root, 'meeting-details-modal-m1');
    expect(tagged.map(n => n.type)).toEqual(['Modal', 'View']);
    expect(tagged[0].props.visible).toBe(true);
  });

  it('closes on the ✕ button', async () => {
    const root = await openDetails();
    await pressID(root, 'meeting-details-close-button');
    // React Native 0.88 renders no host Modal while it is hidden.
    expect(byTestID(root, 'meeting-details-modal-m1')).toEqual([]);
  });

  it('closes on the hardware back request', async () => {
    const root = await openDetails();
    const [modal] = byTestID(root, 'meeting-details-modal-m1');
    await act(async () => modal.props.onRequestClose());
    expect(byTestID(root, 'meeting-details-modal-m1')).toEqual([]);
  });

  it('keeps the testID of the last meeting after closing', async () => {
    const root = await openDetails();
    await pressID(root, 'meeting-details-close-button');
    expect(has(root, 'meeting-details-modal-undefined')).toBe(false);
  });

  it.each([
    ['Monday', '19:30', 'Monday at 7:30 PM'],
    ['monday', undefined, 'Monday at Time TBD'],
    ['', '19:30', 'Schedule TBD'],
    ['saturday', '7:30 PM', 'Saturday at 7:30 AM'],
  ])('day %p time %p reads %p', async (day, time, shown) => {
    expect(value(await openDetails({day, time}), 'Time:')).toEqual([shown]);
  });
});

describe('GroupScheduleScreen — details location', () => {
  it.each([
    ['location', {location: 'Church'}, 'Church'],
    ['the meeting name when no location', {}, 'Tuesday Night Group'],
    ['a placeholder when neither', {name: ''}, 'Location name not specified'],
    ['not locationName', {locationName: 'Hall'}, 'Tuesday Night Group'],
  ])('names %s', async (_label, fields, shown) => {
    expect(value(await openDetails(fields), 'Location:')[0]).toBe(shown);
  });

  it.each([
    ['street and city line', {address: '1 Main', city: 'Town'}, '1 Main\nTown'],
    ['street over address', {street: '2 Elm'}, '2 Elm\n'],
    ['address over street', {address: '1 Main', street: '2 Elm'}, '1 Main\n'],
    ['city line only', {city: 'Town', zip: '12345'}, '\nTown, 12345'],
    ['nothing', {}, 'Address not specified'],
  ])('address: %s', async (_label, fields, shown) => {
    expect(value(await openDetails(fields), 'Location:')[1]).toBe(shown);
  });

  it('an online meeting shows the join link and notes, no address', async () => {
    const root = await openDetails({
      online: true,
      link: 'https://zoom.example/j/1',
      onlineNotes: 'Passcode on request',
      address: '1 Main',
    });
    expect(value(root, 'Location:')).toEqual([
      'Online Meeting',
      'Join Meeting',
      'Passcode on request',
    ]);
    await pressID(root, 'meeting-details-join-link-button');
    expect(Linking.openURL).toHaveBeenCalledWith('https://zoom.example/j/1');
  });

  it('an online meeting without link or notes shows only the label', async () => {
    const root = await openDetails({online: true});
    expect(value(root, 'Location:')).toEqual(['Online Meeting']);
    expect(has(root, 'meeting-details-join-link-button')).toBe(false);
  });

  it('an online meeting with a null link shows no join button', async () => {
    const root = await openDetails({online: true, link: null});
    expect(has(root, 'meeting-details-join-link-button')).toBe(false);
  });
});

describe('GroupScheduleScreen — directions', () => {
  const coords = {lat: 39.78, lng: -89.65};

  it('opens Apple Maps with the unencoded name and coordinates', async () => {
    const root = await openDetails({...coords, name: 'Hope & Unity #2'});
    const directions = textNode(root, 'Get Directions');
    await press(directions);
    expect(Linking.openURL).toHaveBeenCalledWith(
      'maps:0,0?q=Hope & Unity #2@39.78,-89.65',
    );
  });

  it('is hidden for an online meeting', async () => {
    const root = await openDetails({...coords, online: true});
    expect(texts(root)).not.toContain('Get Directions');
  });

  it.each([
    ['no coordinates', {}],
    ['no lng', {lat: 39.78}],
  ])('is hidden with %s', async (_label, fields) => {
    expect(texts(await openDetails(fields))).not.toContain('Get Directions');
  });

  it('a zero coordinate hides directions and renders a stray 0', async () => {
    // Pinned bug: `lat && lng && <View/>` renders the number 0 into the
    // ScrollView, which React Native rejects outside a <Text>.
    const root = await openDetails({lat: 51.5, lng: 0});
    expect(texts(root)).not.toContain('Get Directions');
    expect(strayChildren(sheet(root))).toEqual([0]);
  });
});

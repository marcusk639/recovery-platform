/**
 * MeetingFinderScreen place search (#445): the location chip and the
 * "Choose a location" button open the shared place-search modal; a picked
 * place re-fetches meetings near it and becomes the search origin, and
 * "Use my location" goes back to the device.
 */
import {
  DEVICE,
  act,
  byTestID,
  dispatched,
  fetches,
  flush,
  meeting,
  mockGetCurrentPosition,
  mockState,
  modal,
  noFix,
  pickPlace,
  press,
  render,
  setOS,
  setUp,
  textOf,
  texts,
} from '../../../__tests__/meetingFinderHarness';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();
beforeEach(() => setOS('ios'));

const chip = (root: ReactTestInstance) =>
  byTestID(root, 'meeting-finder-location-chip')[0];

describe('MeetingFinderScreen place-search modal', () => {
  it('is closed on mount, with the Meetings title and label', async () => {
    await render();
    expect(modal()).toMatchObject({
      visible: false,
      title: 'Find Meetings Near',
      label: 'Search for a city, address or place',
      initialAddress: undefined,
    });
  });

  it('opens from the location chip and closes from its close action', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    expect(modal().visible).toBe(true);
    await act(async () => modal().onClose());
    expect(modal().visible).toBe(false);
    expect(fetches()).toHaveLength(1);
  });

  it('opens from "Choose a location" when there is no fix', async () => {
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    await press(root, 'meeting-finder-choose-location');
    expect(modal().visible).toBe(true);
  });

  it('closes and fetches near the picked place', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(modal().visible).toBe(false);
    expect(fetches().at(-1)).toEqual({
      location: {lat: 30.27, lng: -97.74},
      filters: {day: undefined, type: undefined},
    });
    expect(texts(root)).toContain('Near Austin, TX, USA');
  });

  it('starts the next search from the picked address', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    await press(root, 'meeting-finder-location-chip');
    expect(modal().initialAddress).toBe('Austin, TX, USA');
  });

  it('fetches near a second picked place', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace({address: 'Dallas, TX', latitude: 32.78, longitude: -96.8});
    expect(fetches().at(-1)?.location).toEqual({lat: 32.78, lng: -96.8});
    expect(texts(root)).toContain('Near Dallas, TX');
  });
});

describe('MeetingFinderScreen location bar', () => {
  it('offers "Search near a place" and no "Use my location" before a pick', async () => {
    const root = await render();
    expect(chip(root).props.accessibilityLabel).toBe('Search near a place');
    expect(chip(root).props.accessibilityRole).toBe('button');
    expect(
      chip(root)
        .findAll(n => n.type === 'Text')
        .map(textOf),
    ).toEqual(['Search near a place']);
    expect(byTestID(root, 'meeting-finder-use-my-location')).toHaveLength(0);
  });

  it('names the picked place and offers "Use my location"', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(chip(root).props.accessibilityLabel).toBe(
      'Searching near Austin, TX, USA. Change location',
    );
    expect(
      chip(root)
        .findAll(n => n.type === 'Text')
        .map(textOf),
    ).toEqual(['Austin, TX, USA']);
    expect(texts(root)).toContain('Use my location');
  });

  it('returns to the device and drops the pick when "Use my location" gets a fix', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    await press(root, 'meeting-finder-use-my-location');
    expect(fetches().at(-1)?.location).toEqual(DEVICE);
    expect(chip(root).props.accessibilityLabel).toBe('Search near a place');
    expect(byTestID(root, 'meeting-finder-use-my-location')).toHaveLength(0);
    expect(modal().initialAddress).toBeUndefined();
  });

  it('asks for a fresh fix on "Use my location"', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    await press(root, 'meeting-finder-use-my-location');
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(2);
  });
});

describe('MeetingFinderScreen a late GPS fix after a pick', () => {
  it('records the device location without re-fetching or dropping the pick', async () => {
    let deliver: (p: object) => void = () => {};
    mockGetCurrentPosition.mockImplementation((ok: typeof deliver) => {
      deliver = ok;
    });
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    await act(async () => {
      deliver({coords: {latitude: 1, longitude: 2}});
      await flush();
    });
    expect(dispatched('meetings/setUserLocation')).toEqual([{lat: 1, lng: 2}]);
    expect(fetches()).toHaveLength(1);
    expect(fetches()[0].location).toEqual({lat: 30.27, lng: -97.74});
    expect(chip(root).props.accessibilityLabel).toContain('Austin, TX, USA');
  });
});

describe('MeetingFinderScreen distances from a picked place', () => {
  it('measures card distances from the picked place, not the device', async () => {
    mockState.meetings = [meeting({lat: 30.27, lng: -97.74})];
    const root = await render();
    const cardLines = () =>
      byTestID(root, 'meeting-card-m1')[0]
        .findAll(n => n.type === 'Text')
        .map(textOf);
    expect(cardLines()).toContain('1444.3 mi');
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(cardLines()).toContain('0.0 mi');
  });
});

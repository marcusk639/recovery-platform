import type {Meeting} from '../../../../types';
import {
  groupAddressText,
  groupLocationFromPlace,
  meetingLocationUpdates,
  needsStreetFallback,
  type PickedPlace,
} from '../locationRules';

const blank: Meeting = {id: '', name: 'M', type: 'AA', day: '', time: ''};
const place = (p: Partial<PickedPlace>) => p as PickedPlace;

describe('meetingLocationUpdates', () => {
  it('takes the parts and coordinates the picker gives', () => {
    expect(
      meetingLocationUpdates(
        place({
          address: '1 Elm Street',
          city: 'Springfield',
          state: 'IL',
          zip: '62704',
          latitude: 39.78,
          longitude: -89.65,
        }),
        blank,
      ),
    ).toEqual({
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      lat: 39.78,
      lng: -89.65,
    });
  });

  it('parses city, state and zip out of a bare address', () => {
    expect(
      meetingLocationUpdates(
        place({address: '123 Main St, Springfield, IL 62704, USA'}),
        blank,
      ),
    ).toEqual({
      address: '123 Main St, Springfield, IL 62704, USA',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
    });
  });

  it('keeps a first part with a street word as the street', () => {
    expect(
      meetingLocationUpdates(
        place({address: '12 Oak Avenue, Springfield'}),
        blank,
      ),
    ).toEqual({
      address: '12 Oak Avenue, Springfield',
      street: '12 Oak Avenue',
      city: 'Springfield',
    });
  });

  it('matches street words inside other words', () => {
    expect(meetingLocationUpdates(place({address: 'Norway'}), blank)).toEqual({
      address: 'Norway',
      street: 'Norway',
    });
  });

  it('takes the first word of a state without a two-letter code', () => {
    expect(
      meetingLocationUpdates(
        place({address: '1 Elm Street, Springfield, New York 10001'}),
        blank,
      ),
    ).toMatchObject({state: 'New'});
  });

  it('keeps a given city, ignores a given state, and parses the zip', () => {
    expect(
      meetingLocationUpdates(
        place({address: 'a, b, KY 40065', city: 'C', state: 'IL'}),
        blank,
      ),
    ).toEqual({address: 'a, b, KY 40065', city: 'C', zip: '40065'});
  });

  it('parses a state code without a zip', () => {
    expect(
      meetingLocationUpdates(place({address: 'a, b, KY', zip: '1'}), blank),
    ).toEqual({address: 'a, b, KY', city: 'b', state: 'KY'});
  });

  it('uses the given state and zip for a two-part address', () => {
    expect(
      meetingLocationUpdates(
        place({address: 'a, b', state: 'S', zip: 'Z'}),
        blank,
      ),
    ).toEqual({address: 'a, b', city: 'b', state: 'S', zip: 'Z'});
  });

  it('uses the given city when it has one and the address parses', () => {
    expect(
      meetingLocationUpdates(place({address: 'a, b', city: 'C'}), blank),
    ).toEqual({address: 'a, b', city: 'C'});
  });

  it('drops zero coordinates and blanks a missing address', () => {
    expect(
      meetingLocationUpdates(place({latitude: 0, longitude: 5}), blank),
    ).toEqual({address: '', lng: 5});
  });

  it('fills an empty location name and a missing country only', () => {
    const picked = place({
      address: 'A',
      city: 'C',
      state: 'S',
      zip: 'Z',
      placeName: 'Church',
      country: 'US',
    });
    expect(meetingLocationUpdates(picked, blank)).toMatchObject({
      location: 'Church',
      country: 'US',
    });
    const kept = meetingLocationUpdates(picked, {
      ...blank,
      location: 'Hall',
      country: 'USA',
    });
    expect(kept).not.toHaveProperty('location');
    expect(kept).not.toHaveProperty('country');
  });
});

describe('needsStreetFallback', () => {
  it('is true only for a street without an address', () => {
    expect(needsStreetFallback({...blank, street: 'S'})).toBe(true);
    expect(needsStreetFallback({...blank, street: 'S', address: 'A'})).toBe(
      false,
    );
    expect(needsStreetFallback(blank)).toBe(false);
  });
});

describe('group location', () => {
  const current = {
    address: 'old',
    city: 'old',
    state: 'old',
    zip: 'old',
    locationName: 'Our Room',
    latitude: 1,
    longitude: 2,
  };

  it('replaces the address parts and keeps the name without a place name', () => {
    expect(groupLocationFromPlace(current, place({address: 'A'}))).toEqual({
      address: 'A',
      city: '',
      state: '',
      zip: '',
      latitude: undefined,
      longitude: undefined,
      locationName: 'Our Room',
    });
    expect(
      groupLocationFromPlace(current, place({placeName: 'Church'}))
        .locationName,
    ).toBe('Church');
  });

  it('formats the address, empty slots and all', () => {
    expect(groupAddressText(current)).toBe('old, old, old old');
    expect(
      groupAddressText({...current, address: 'A', city: '', state: ''}),
    ).toBe('A, ,  old');
    expect(groupAddressText({...current, address: ''})).toBe('');
  });
});

import {hasCoordinates} from '../locationUtils';

describe('hasCoordinates', () => {
  it('is true only when both lat and lng are non-zero numbers', () => {
    expect(hasCoordinates({lat: 40, lng: -74})).toBe(true);
    expect(hasCoordinates({lat: -33.9, lng: 18.4})).toBe(true);
  });

  it.each([
    [{}],
    [{lat: 40}],
    [{lng: -74}],
    [{lat: 0, lng: -74}],
    [{lat: 51.5, lng: 0}],
    [{lat: null, lng: null}],
  ])('is false (never 0) for %p', place => {
    expect(hasCoordinates(place)).toBe(false);
  });
});

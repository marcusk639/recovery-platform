/**
 * findMeetings has no data source for Religious or Al-Anon meetings, so the
 * Meetings tab must not offer them as type filters. The types stay in code.
 */
import React from 'react';
import renderer, {act, ReactTestRenderer} from 'react-test-renderer';
import MeetingFinderScreen from '../MeetingFinderScreen';

jest.mock('../../../store', () => {
  const reducer = jest.requireActual(
    '../../../store/slices/meetingsSlice',
  ).default;
  const state = {meetings: reducer(undefined, {type: '@@INIT'})};
  return {
    useAppDispatch: () => jest.fn(),
    useAppSelector: (selector: (s: unknown) => unknown) => selector(state),
  };
});

async function typeChipIds(): Promise<string[]> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MeetingFinderScreen />);
  });
  const ids = tree.root
    .findAll(node => typeof node.props.testID === 'string')
    .map(node => node.props.testID as string)
    .filter(id => id.startsWith('type-chip-'));
  return [...new Set(ids)];
}

describe('MeetingFinderScreen type chips', () => {
  it('offers the searchable meeting types', async () => {
    const ids = await typeChipIds();
    expect(ids).toEqual(
      expect.arrayContaining([
        'type-chip-All',
        'type-chip-AA',
        'type-chip-NA',
        'type-chip-Celebrate Recovery',
      ]),
    );
  });

  it('does not offer Religious or Al-Anon', async () => {
    const ids = await typeChipIds();
    expect(ids).not.toContain('type-chip-Religious');
    expect(ids.some(id => /al-?anon/i.test(id))).toBe(false);
  });
});

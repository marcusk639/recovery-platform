/**
 * Onboarding search runs before sign-in through the searchGroupsByName
 * callable, which returns only public fields: no admins list and no member
 * count. The preview reads isClaimed and leaves the member row out.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Text} from 'react-native';

import GroupPreviewCard from '../GroupPreviewCard';
import {HomeGroup} from '../../../types';

const publicResult = (fields: Partial<HomeGroup>) =>
  ({
    id: 'g1',
    name: 'Hope Group',
    type: 'AA',
    city: 'Springfield',
    state: 'IL',
    ...fields,
  } as HomeGroup);

const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''));

const render = async (group: HomeGroup) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <GroupPreviewCard
        group={group}
        mode="admin"
        onJoin={jest.fn()}
        onGoBack={jest.fn()}
      />,
    );
  });
  return texts(tree!);
};

it('offers admin access for a claimed public result with no admins list', async () => {
  const shown = await render(publicResult({isClaimed: true}));

  expect(shown).toContain('Request Admin Access');
  expect(shown).not.toContain('Claim This Group');
});

it('offers the claim for an unclaimed public result', async () => {
  const shown = await render(publicResult({isClaimed: false}));

  expect(shown).toContain('Claim This Group');
});

it('leaves the member count out when the result has none', async () => {
  const shown = await render(publicResult({isClaimed: false}));

  expect(shown.some(text => text.includes('members'))).toBe(false);
});

it('still reads a full group document the signed-in search returns', async () => {
  const shown = await render(
    publicResult({admins: ['a1'], memberCount: 12} as Partial<HomeGroup>),
  );

  expect(shown).toContain('Request Admin Access');
  expect(shown).toContain('12 members');
});

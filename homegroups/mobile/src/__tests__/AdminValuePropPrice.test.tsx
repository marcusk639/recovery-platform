/**
 * The admin value-prop surfaces (onboarding slide, claim modal, group screen)
 * show the live group price that checkout charges, never a hard-coded one,
 * and no amount at all while it loads or if it cannot be loaded.
 */
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, ReactTestRenderer} from 'react-test-renderer';
// Mocked in jest.setup.js; these tests only re-point httpsCallable.
import functions from '@react-native-firebase/functions';
import AdminValuePropSlide from '../components/onboarding/AdminValuePropSlide';
import AdminValuePropModal from '../components/payments/AdminValuePropModal';
import AdminValuePropScreen from '../screens/onboarding/AdminValuePropScreen';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), setOptions: jest.fn()}),
  useRoute: () => ({params: {groupId: 'g1', groupName: 'Home Group'}}),
}));

let mockSignedIn = true;
jest.mock('../store', () => ({
  useAppSelector: (select: (state: unknown) => unknown) =>
    select({auth: {user: mockSignedIn ? {uid: 'u1'} : null}}),
}));

let priceCallable: jest.Mock;

function routePrice(stub: () => Promise<{data: unknown}>) {
  priceCallable = jest.fn(stub);
  (functions().httpsCallable as jest.Mock).mockImplementation((name: string) =>
    name === 'getGroupSubscriptionPrice'
      ? priceCallable
      : jest.fn(() => Promise.resolve({data: {}})),
  );
}

const annual = (unitAmount: number) => () =>
  Promise.resolve({data: {unitAmount, currency: 'usd', interval: 'year'}});

const texts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));

const amounts = (tree: ReactTestRenderer) =>
  texts(tree).filter(text => /\$\d/.test(text));

async function render(element: React.ReactElement) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree;
}

const surfaces: Array<[string, () => React.ReactElement]> = [
  ['onboarding slide', () => <AdminValuePropSlide onContinue={jest.fn()} />],
  [
    'claim modal',
    () => (
      <AdminValuePropModal visible onClose={jest.fn()} onContinue={jest.fn()} />
    ),
  ],
  ['value-prop screen', () => <AdminValuePropScreen />],
];

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(surfaces)('%s price', (_name, element) => {
  it('shows the live annual price', async () => {
    routePrice(annual(2400));
    const tree = await render(element());

    expect(amounts(tree)).toEqual(['$24']);
    expect(texts(tree)).toContain('/year');
    expect(priceCallable).toHaveBeenCalledTimes(1);
  });

  it('shows no amount while the price loads', async () => {
    routePrice(() => new Promise(() => {}));
    const tree = await render(element());

    expect(amounts(tree)).toEqual([]);
    expect(texts(tree)).toContain('Loading price…');
  });

  it('shows no amount when the price cannot be loaded', async () => {
    routePrice(() => Promise.reject(new Error('offline')));
    const tree = await render(element());

    expect(amounts(tree)).toEqual([]);
    expect(texts(tree)).toContain('Price shown before you pay');
  });
});

describe('when the price cannot be fetched yet', () => {
  it('does not ask for it during signed-out onboarding', async () => {
    mockSignedIn = false;
    routePrice(annual(2400));
    const tree = await render(<AdminValuePropSlide onContinue={jest.fn()} />);

    expect(priceCallable).not.toHaveBeenCalled();
    expect(amounts(tree)).toEqual([]);
    expect(texts(tree)).toContain('Price shown before you pay');
  });

  it('does not ask for it while the claim modal is hidden', async () => {
    routePrice(annual(2400));
    await render(
      <AdminValuePropModal
        visible={false}
        onClose={jest.fn()}
        onContinue={jest.fn()}
      />,
    );

    expect(priceCallable).not.toHaveBeenCalled();
  });
});

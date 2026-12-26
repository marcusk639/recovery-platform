/**
 * HandoffConfirmationScreen: the subscription upsell offered after a
 * successful handoff in an unclaimed group, and its 7-day snooze.
 */
import {
  act,
  AsyncStorage,
  DAY_MS,
  mockNavigate,
  mockPopTo,
  mockState,
  NOW,
  pressAlert,
  pressText,
  render,
  rerender,
  setHandoff,
  setUp,
  styleOf,
  textNode,
  texts,
  UPSELL_KEY,
  upsellModal,
  viewOf,
} from '../../../__tests__/handoffConfirmationHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>['root'];

const TITLE = 'Great work completing your handoff!';
const BODY =
  "Keep it going — subscribe to unlock annual reports, trend analysis, and unlimited handoff history. You'll see the price before you pay.";
const TREASURY = ['GroupTreasury', {groupId: 'g1', groupName: 'Test Group'}];

const unclaimed = () => {
  mockState.groups.g1 = {id: 'g1', name: 'Test Group', isClaimed: false};
};

/** Completes the handoff and presses OK on the success alert. */
const completeAndOk = async (root: Root) => {
  await pressText(root, 'Complete Handoff');
  await pressAlert('Complete Transfer');
  await pressAlert('OK');
};

it('is hidden before any handoff completes', async () => {
  unclaimed();
  const tree = await render();

  const modal = upsellModal(tree.root);
  expect(modal.props.visible).toBe(false);
  expect(modal.props.transparent).toBe(true);
  expect(texts(tree.root)).not.toContain(TITLE);
});

describe('when the group is unclaimed', () => {
  it('shows the upsell instead of leaving when it was never dismissed', async () => {
    unclaimed();
    const getItem = jest.spyOn(AsyncStorage, 'getItem');
    const tree = await render();
    await completeAndOk(tree.root);

    expect(getItem).toHaveBeenCalledWith(UPSELL_KEY);
    expect(upsellModal(tree.root).props.visible).toBe(true);
    const all = texts(tree.root);
    const at = all.indexOf(TITLE);
    expect(all.slice(at, at + 4)).toEqual([
      TITLE,
      BODY,
      'Start Free Trial',
      'Maybe Later',
    ]);
    expect(mockPopTo).not.toHaveBeenCalled();
  });

  it('treats a group that is not loaded as unclaimed', async () => {
    mockState.groups = {};
    const tree = await render();
    await completeAndOk(tree.root);

    expect(upsellModal(tree.root).props.visible).toBe(true);
    expect(mockPopTo).not.toHaveBeenCalled();
  });

  it.each([
    ['1 ms ago', 1],
    ['3 days ago', 3 * DAY_MS],
    ['exactly 7 days ago', 7 * DAY_MS],
  ])('returns to the treasury when dismissed %s', async (_label, ago) => {
    unclaimed();
    await AsyncStorage.setItem(UPSELL_KEY, String(NOW - ago));
    const tree = await render();
    await completeAndOk(tree.root);

    expect(upsellModal(tree.root).props.visible).toBe(false);
    expect(mockPopTo).toHaveBeenCalledTimes(1);
    expect(mockPopTo).toHaveBeenCalledWith(...TREASURY);
  });

  it.each([
    ['7 days and 1 ms ago', 7 * DAY_MS + 1],
    ['30 days ago', 30 * DAY_MS],
  ])('shows the upsell again when dismissed %s', async (_label, ago) => {
    unclaimed();
    await AsyncStorage.setItem(UPSELL_KEY, String(NOW - ago));
    const tree = await render();
    await completeAndOk(tree.root);

    expect(upsellModal(tree.root).props.visible).toBe(true);
    expect(mockPopTo).not.toHaveBeenCalled();
  });

  it('returns to the treasury when the stored time is not a number (pre-existing)', async () => {
    unclaimed();
    await AsyncStorage.setItem(UPSELL_KEY, 'not-a-time');
    const tree = await render();
    await completeAndOk(tree.root);

    expect(upsellModal(tree.root).props.visible).toBe(false);
    expect(mockPopTo).toHaveBeenCalledWith(...TREASURY);
  });
});

describe('upsell buttons', () => {
  it('Maybe Later stores the dismissal time, hides the upsell and returns', async () => {
    unclaimed();
    const tree = await render();
    await completeAndOk(tree.root);
    const setItem = jest.spyOn(AsyncStorage, 'setItem');
    await pressText(tree.root, 'Maybe Later');

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledWith(UPSELL_KEY, String(NOW));
    expect(await AsyncStorage.getItem(UPSELL_KEY)).toBe(String(NOW));
    expect(upsellModal(tree.root).props.visible).toBe(false);
    expect(mockPopTo).toHaveBeenCalledTimes(1);
    expect(mockPopTo).toHaveBeenCalledWith(...TREASURY);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('Start Free Trial opens the upgrade screen without storing or returning', async () => {
    unclaimed();
    const tree = await render();
    await completeAndOk(tree.root);
    const setItem = jest.spyOn(AsyncStorage, 'setItem');
    await pressText(tree.root, 'Start Free Trial');

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('SubscriptionUpgrade', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
    expect(upsellModal(tree.root).props.visible).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
    expect(mockPopTo).not.toHaveBeenCalled();
  });

  it('ignores the Android back request', async () => {
    unclaimed();
    const tree = await render();
    await completeAndOk(tree.root);
    await act(async () => {
      upsellModal(tree.root).props.onRequestClose();
    });

    expect(upsellModal(tree.root).props.visible).toBe(true);
    expect(mockPopTo).not.toHaveBeenCalled();
  });
});

describe('upsell card insets', () => {
  const cardStyle = (root: Root) => styleOf(viewOf(textNode(root, TITLE)));

  it('keeps 40pt bottom padding with no bottom inset', async () => {
    unclaimed();
    const tree = await render();
    await completeAndOk(tree.root);

    expect(cardStyle(tree.root).paddingBottom).toBe(40);
    expect(cardStyle(tree.root).backgroundColor).toBe('#FFFFFF');
  });

  it('adds the bottom inset to the padding', async () => {
    unclaimed();
    mockState.insets = {top: 30, bottom: 24};
    const tree = await render();
    await completeAndOk(tree.root);

    expect(cardStyle(tree.root).paddingBottom).toBe(64);
  });
});

describe('when the store marks the handoff completed first (pre-existing)', () => {
  // The real slice upserts the completed handoff before OK is pressed, so the
  // screen has already switched to its closed view, which has no Modal.
  it('neither shows the upsell nor leaves for an unclaimed group', async () => {
    unclaimed();
    const tree = await render();
    await pressText(tree.root, 'Complete Handoff');
    await pressAlert('Complete Transfer');
    setHandoff({status: 'completed'});
    await rerender(tree);
    await pressAlert('OK');

    expect(texts(tree.root)).toEqual([
      'Handoff Already Complete',
      'This handoff has already been completed.',
      'Go Back',
    ]);
    expect(tree.root.findAll(n => n.props.animationType === 'slide')).toEqual(
      [],
    );
    expect(mockPopTo).not.toHaveBeenCalled();
  });

  it('still returns to the treasury for a claimed group', async () => {
    const tree = await render();
    await pressText(tree.root, 'Complete Handoff');
    await pressAlert('Complete Transfer');
    setHandoff({status: 'completed'});
    await rerender(tree);
    await pressAlert('OK');

    expect(mockPopTo).toHaveBeenCalledWith(...TREASURY);
  });
});

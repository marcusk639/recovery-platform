import {StyleSheet} from 'react-native';
import {
  completeCard,
  fillMeeting,
  flipSwitch,
  layoutHash,
  next,
  pickLocation,
  press,
  render,
  setUp,
  toStep2,
  toStep4,
  typeInto,
  updateState,
} from './createGroupHarness';

// Layout hashes pin the host tree's types, testIDs and flattened styles in
// several states, so moving the styles must keep every value.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

/** Background of each progress circle, step 1 to 4. */
const circles = (root: Root) =>
  root
    .findAll(
      n =>
        n.type === 'View' &&
        StyleSheet.flatten(n.props.style)?.borderRadius === 16 &&
        StyleSheet.flatten(n.props.style)?.width === 32 &&
        StyleSheet.flatten(n.props.style)?.marginBottom === 8,
    )
    .map(n => StyleSheet.flatten(n.props.style).backgroundColor);

describe('CreateGroupScreen — layout', () => {
  it('marks the steps reached so far in the progress bar', async () => {
    const root = await render();
    const grey = '#E0E0E0';
    const blue = '#2196F3';
    expect(circles(root)).toEqual([blue, grey, grey, grey]);
    await toStep2(root);
    expect(circles(root)).toEqual([blue, blue, grey, grey]);
    await fillMeeting(root);
    await next(root);
    expect(circles(root)).toEqual([blue, blue, blue, grey]);
    await next(root);
    expect(circles(root)).toEqual([blue, blue, blue, blue]);
  });

  it('step 1, empty', async () => {
    const root = await render();
    expect(layoutHash(root)).toBe('8769315672379750776e5cdddea0f3bbbb670f5d');
  });

  it('step 1, with errors and the custom type input', async () => {
    const root = await render();
    await next(root);
    await press(root, 'Custom');
    expect(layoutHash(root)).toBe('1324b6f567a00794055324ed2e338ef87afe5778');
  });

  it('step 2, two meetings, the second online with an error', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await press(root, '+');
    await press(root, 'No');
    await next(root);
    expect(layoutHash(root)).toBe('ffc05d41de632ad5fb79b8b16dc9940053a52573');
  });

  it('step 2, in person with errors', async () => {
    const root = await render();
    await toStep2(root);
    await next(root);
    expect(layoutHash(root)).toBe('86206d5f05c93dccdb9468082bff4dce74217f12');
  });

  it('step 3, custom location with an error', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await flipSwitch(root, 'Set specific group location', true);
    await next(root);
    await pickLocation({address: '7 Main Street'});
    await typeInto(root, 'e.g. JOHN2024', 'abc');
    expect(layoutHash(root)).toBe('f468b50181ed56de47134ea333a11898d3a5887e');
  });

  it('step 4, the price notice and a complete card, while loading', async () => {
    const root = await render();
    await toStep4(root);
    await completeCard();
    expect(layoutHash(root)).toBe('db4934d4ec19dea8a2019296b7ae913f760df2a9');
    await updateState({status: 'loading'});
    expect(layoutHash(root)).toBe('9e0c318a63d511109ec2d85ce4af5698965df3b5');
  });
});

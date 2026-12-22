import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import MessageBubble from '../MessageBubble';

jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock('react-native-fast-image', () => {
  const FastImage = () => null;
  FastImage.resizeMode = {contain: 'contain'};
  return FastImage;
});

function mount(element: React.ReactElement): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
}

// React Native throws "Text strings must be rendered within a <Text>" for a
// bare string or number outside <Text>; the test renderer doesn't.
const bareTextOutsideText = (root: ReactTestInstance) =>
  root
    .findAll(n => typeof n.type === 'string' && n.type !== 'Text')
    .flatMap(n => n.children.filter(c => typeof c !== 'object'))
    .map(String);

describe('MessageBubble attachments', () => {
  it('renders no bare 0 for a zero file size or voice duration', () => {
    const message = {
      id: 'm1',
      senderId: 'u2',
      senderName: 'Sam',
      text: '',
      sentAt: 0,
      attachments: [
        {type: 'file', url: 'f', name: 'empty.txt', size: 0},
        {type: 'voice', url: 'v', duration: 0},
      ],
    } as any;
    const root = mount(
      <MessageBubble message={message} isCurrentUser={false} />,
    );
    expect(bareTextOutsideText(root)).toEqual([]);
  });

  it('still shows a non-zero size and duration', () => {
    const message = {
      id: 'm2',
      senderId: 'u2',
      senderName: 'Sam',
      text: '',
      sentAt: 0,
      attachments: [
        {type: 'file', url: 'f', name: 'a.pdf', size: 2048},
        {type: 'voice', url: 'v', duration: 65},
      ],
    } as any;
    const root = mount(
      <MessageBubble message={message} isCurrentUser={false} />,
    );
    const shown = root
      .findAll(n => n.type === 'Text')
      .map(n => [n.props.children].flat(Infinity).join(''));
    expect(shown).toEqual(expect.arrayContaining(['2.0 KB', '1:05']));
  });
});

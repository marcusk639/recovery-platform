import React from 'react';
import {Animated} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {MessageText} from '../MessageText';
import {MessageAttachments} from '../MessageAttachments';
import {ReactionPicker} from '../ReactionPicker';
import {ImageViewer} from '../ImageViewer';
import {TypingIndicator} from '../MessageComposer';

jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

function mount(element: React.ReactElement): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
}

const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat(Infinity).join(''));

describe('MessageText', () => {
  it('renders nothing for empty text', () => {
    const root = mount(<MessageText text="" members={[]} currentUid="u1" />);
    expect(root.findAll(n => n.type === 'Text')).toHaveLength(0);
  });

  it('highlights only a mention of the current user', () => {
    const members = [
      {id: 'u1', name: 'Me'},
      {id: 'u2', name: 'Al'},
    ];
    const root = mount(
      <MessageText text="@Me @Al" members={members} currentUid="u1" />,
    );
    const styleFor = (value: string) =>
      root.findAll(n => n.type === 'Text' && n.props.children === value)[0]
        .props.style;
    expect(styleFor('@Me').backgroundColor).toBe('#FFF9C4');
    expect(styleFor('@Al').backgroundColor).toBeUndefined();
  });
});

describe('MessageAttachments', () => {
  it('renders nothing without attachments', () => {
    const root = mount(
      <MessageAttachments
        messageId="m"
        attachments={[]}
        onImagePress={jest.fn()}
      />,
    );
    expect(root.children).toHaveLength(0);
  });

  it('passes the tapped image URL up', () => {
    const onImagePress = jest.fn();
    const root = mount(
      <MessageAttachments
        messageId="m"
        attachments={[{type: 'image', url: 'img'}]}
        onImagePress={onImagePress}
      />,
    );
    const button = root.findAll(n => n.props.onPress && n.props.style)[0];
    act(() => button.props.onPress());
    expect(onImagePress).toHaveBeenCalledWith('img');
  });

  it('draws a seven-bar waveform for voice notes', () => {
    const root = mount(
      <MessageAttachments
        messageId="m"
        attachments={[{type: 'voice', url: 'v'}]}
        onImagePress={jest.fn()}
      />,
    );
    const bars = root.findAll(
      n =>
        n.type === 'View' &&
        [n.props.style].flat().some((s: any) => s?.width === 3),
    );
    expect(bars).toHaveLength(7);
  });
});

// React Native throws "Text strings must be rendered within a <Text>" for a
// bare string or number outside <Text>; the test renderer doesn't.
const bareTextOutsideText = (root: ReactTestInstance) =>
  root
    .findAll(n => typeof n.type === 'string' && n.type !== 'Text')
    .flatMap(n => n.children.filter(c => typeof c !== 'object'))
    .map(String);

describe('MessageAttachments with a zero size or duration', () => {
  it('renders no bare 0 and no size or duration text', () => {
    const root = mount(
      <MessageAttachments
        messageId="m"
        attachments={[
          {type: 'file', url: 'f', name: 'empty.txt', size: 0},
          {type: 'voice', url: 'v', duration: 0},
        ]}
        onImagePress={jest.fn()}
      />,
    );
    expect(bareTextOutsideText(root)).toEqual([]);
    expect(texts(root)).toEqual(['empty.txt']);
  });
});

describe('ReactionPicker', () => {
  const handlers = {
    onReact: jest.fn(),
    onReply: jest.fn(),
    onReport: jest.fn(),
    onDelete: jest.fn(),
    onDismiss: jest.fn(),
  };

  it('renders nothing without a selected message', () => {
    const root = mount(
      <ReactionPicker
        messageId={null}
        opacity={new Animated.Value(0)}
        {...handlers}
      />,
    );
    expect(root.children).toHaveLength(0);
  });

  it('reacts to the selected message', () => {
    const root = mount(
      <ReactionPicker
        messageId="m9"
        opacity={new Animated.Value(1)}
        {...handlers}
      />,
    );
    const option = root.findAll(
      n => n.props.testID === 'chat-reaction-option-wow',
    )[0];
    act(() => option.props.onPress());
    expect(handlers.onReact).toHaveBeenCalledWith('m9', 'wow');
  });
});

describe('TypingIndicator and ImageViewer', () => {
  it('shows nothing when nobody is typing', () => {
    expect(texts(mount(<TypingIndicator names={[]} />))).toEqual([]);
    expect(texts(mount(<TypingIndicator names={['Al']} />))).toEqual([
      'Al is typing...',
    ]);
  });

  it('renders no modal without an image', () => {
    const root = mount(<ImageViewer imageUrl={null} onClose={jest.fn()} />);
    expect(root.children).toHaveLength(0);
  });
});

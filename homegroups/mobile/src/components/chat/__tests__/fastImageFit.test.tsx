/**
 * FastImage 10 removed `resizeMode` and ignores it silently, so an unconverted
 * call site loses `contain` and crops chat photos with no error. FastImage 10
 * also fades images in on Android unless the defaults turn it off. These tests
 * pin both behaviours (RN 0.88 upgrade, plan Task 2 Step 3a).
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import {Image} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import FastImage from 'react-native-fast-image';
import MessageBubble from '../MessageBubble';
import ImageViewer from '../ImageViewer';
import {configureFastImage} from '../../../config/fastImageDefaults';

const PHOTO = 'https://example.test/photo.jpg';

function imageProps(element: React.ReactElement) {
  let tree: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  const images = tree!.root
    .findAllByType(Image)
    .filter(node => node.props.source?.uri === PHOTO);
  expect(images).toHaveLength(1);
  return images[0].props;
}

describe('chat photos keep contain', () => {
  it('MessageBubble renders an image attachment with objectFit contain and no resizeMode', () => {
    const props = imageProps(
      <MessageBubble
        isCurrentUser={false}
        message={
          {
            id: 'm1',
            text: '',
            senderId: 'u2',
            senderName: 'Sam',
            attachments: [{type: 'image', url: PHOTO}],
          } as any
        }
      />,
    );
    expect(props.objectFit).toBe('contain');
    expect(props).not.toHaveProperty('resizeMode');
  });

  it('ImageViewer renders the photo with objectFit contain and no resizeMode', () => {
    const props = imageProps(
      <ImageViewer visible imageUri={PHOTO} onClose={() => {}} />,
    );
    expect(props.objectFit).toBe('contain');
    expect(props).not.toHaveProperty('resizeMode');
  });
});

describe('FastImage defaults', () => {
  it('turns the Android fade-in off', () => {
    configureFastImage();
    expect(FastImage.setDefaults).toHaveBeenCalledWith({transition: false});
  });

  it('is applied by App.tsx at module load, before the first render', () => {
    const app = fs.readFileSync(
      path.resolve(__dirname, '../../../../App.tsx'),
      'utf8',
    );
    expect(app).toMatch(
      /^import \{configureFastImage\} from '\.\/src\/config\/fastImageDefaults';$/m,
    );
    expect(app).toMatch(/^configureFastImage\(\);$/m);
  });
});

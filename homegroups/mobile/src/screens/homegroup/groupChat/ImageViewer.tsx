import React from 'react';
import {
  Dimensions,
  Linking,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import FastImage from 'react-native-fast-image';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useModalInsets} from '../../../hooks/useModalInsets';

type Props = {
  imageUrl: string | null;
  onClose: () => void;
};

/** Full-screen viewer for an image attachment, with close and download. */
export function ImageViewer({imageUrl, onClose}: Props) {
  const insets = useModalInsets();
  if (!imageUrl) {
    return null;
  }
  return (
    <Modal transparent={true} visible={!!imageUrl} onRequestClose={onClose}>
      <View style={styles.imageViewerContainer}>
        <TouchableOpacity
          style={[styles.imageViewerCloseButton, {top: 40 + insets.top}]}
          onPress={onClose}>
          <Icon name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={1}
          style={styles.imageViewerImageContainer}
          onPress={onClose}>
          <FastImage
            source={{uri: imageUrl}}
            style={styles.imageViewerImage}
            objectFit="contain"
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.imageViewerDownloadButton,
            {bottom: 40 + insets.bottom},
          ]}
          onPress={() => Linking.openURL(imageUrl)}>
          <Icon name="download" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  imageViewerContainer: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageViewerImageContainer: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageViewerImage: {
    width: Dimensions.get('window').width,
    height: Dimensions.get('window').height,
  },
  imageViewerCloseButton: {
    position: 'absolute',
    top: 40,
    right: 20,
    zIndex: 10,
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  imageViewerDownloadButton: {
    position: 'absolute',
    bottom: 40,
    right: 20,
    zIndex: 10,
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
});

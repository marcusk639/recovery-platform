import React from 'react';
import {Linking, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import FastImage from 'react-native-fast-image';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import type {ChatAttachment} from '../../../models/ChatModel';
import {formatDuration, formatFileSize} from './groupChatRules';

type Props = {
  messageId: string;
  attachments: ChatAttachment[] | undefined;
  onImagePress: (url: string) => void;
};

const WAVEFORM_HEIGHTS = [undefined, 15, 18, 12, 16, 10, 14];

function ImageAttachment({url, onPress}: {url: string; onPress: () => void}) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.imageAttachmentContainer}>
      <FastImage
        source={{uri: url}}
        style={styles.imageAttachment}
        resizeMode={FastImage.resizeMode.contain}
      />
      <View style={styles.imageOverlay}>
        <Icon name="magnify-plus-outline" size={16} color="#FFFFFF" />
      </View>
    </TouchableOpacity>
  );
}

function FileAttachment({attachment}: {attachment: ChatAttachment}) {
  return (
    <TouchableOpacity
      onPress={() => Linking.openURL(attachment.url)}
      style={styles.fileAttachmentContainer}>
      <Icon name="file-document-outline" size={24} color="#2196F3" />
      <View style={styles.fileAttachmentDetails}>
        <Text style={styles.fileAttachmentName} numberOfLines={1}>
          {attachment.name || 'Document'}
        </Text>
        {attachment.size ? (
          <Text style={styles.fileAttachmentSize}>
            {formatFileSize(attachment.size)}
          </Text>
        ) : null}
      </View>
      <Icon name="download" size={20} color="#757575" />
    </TouchableOpacity>
  );
}

function VoiceAttachment({attachment}: {attachment: ChatAttachment}) {
  return (
    <View style={styles.voiceAttachmentContainer}>
      <TouchableOpacity
        style={styles.voicePlayButton}
        onPress={() => Linking.openURL(attachment.url)}>
        <Icon name="play" size={20} color="#FFFFFF" />
      </TouchableOpacity>
      <View style={styles.voiceWaveform}>
        {WAVEFORM_HEIGHTS.map((height, i) => (
          <View
            key={i}
            style={
              height === undefined
                ? styles.voiceWaveformBar
                : [styles.voiceWaveformBar, {height}]
            }
          />
        ))}
      </View>
      {attachment.duration ? (
        <Text style={styles.voiceDuration}>
          {formatDuration(attachment.duration)}
        </Text>
      ) : null}
    </View>
  );
}

function GenericAttachment({url}: {url: string}) {
  return (
    <TouchableOpacity
      onPress={() => Linking.openURL(url)}
      style={styles.genericAttachmentContainer}>
      <Text style={styles.genericAttachmentText}>View Attachment</Text>
    </TouchableOpacity>
  );
}

/** A message's image, file, voice and other attachments. */
export function MessageAttachments({
  messageId,
  attachments,
  onImagePress,
}: Props) {
  if (!attachments || attachments.length === 0) {
    return null;
  }
  return (
    <View style={styles.attachmentsContainer}>
      {attachments.map((attachment, index) => {
        const key = `${messageId}-attachment-${index}`;
        switch (attachment.type) {
          case 'image':
            return (
              <ImageAttachment
                key={key}
                url={attachment.url}
                onPress={() => onImagePress(attachment.url)}
              />
            );
          case 'file':
            return <FileAttachment key={key} attachment={attachment} />;
          case 'voice':
            return <VoiceAttachment key={key} attachment={attachment} />;
          default:
            return <GenericAttachment key={key} url={attachment.url} />;
        }
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  attachmentsContainer: {
    marginTop: 8,
    marginBottom: 4,
    maxWidth: 280,
    alignSelf: 'center',
  },
  imageAttachmentContainer: {
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 4,
    backgroundColor: '#f0f0f0',
    position: 'relative',
    width: '100%',
    aspectRatio: 1.5, // Default aspect ratio, will be adjusted by the image's natural ratio
    maxHeight: 250,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageAttachment: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
    maxWidth: 280,
  },
  imageOverlay: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 12,
    padding: 4,
  },
  fileAttachmentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(33, 150, 243, 0.1)',
    borderRadius: 8,
    padding: 10,
    marginBottom: 4,
  },
  fileAttachmentDetails: {
    flex: 1,
    marginHorizontal: 10,
  },
  fileAttachmentName: {
    fontSize: 14,
    color: '#212121',
    fontWeight: '500',
  },
  fileAttachmentSize: {
    fontSize: 12,
    color: '#757575',
    marginTop: 2,
  },
  voiceAttachmentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(33, 150, 243, 0.1)',
    borderRadius: 16,
    padding: 8,
    marginBottom: 4,
  },
  voicePlayButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
  },
  voiceWaveform: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    height: 30,
    marginHorizontal: 12,
  },
  voiceWaveformBar: {
    width: 3,
    height: 12,
    backgroundColor: '#2196F3',
    borderRadius: 1.5,
  },
  voiceDuration: {
    fontSize: 12,
    color: '#757575',
    marginLeft: 4,
  },
  genericAttachmentContainer: {
    padding: 10,
    backgroundColor: 'rgba(33, 150, 243, 0.1)',
    borderRadius: 8,
    marginBottom: 4,
    alignItems: 'center',
  },
  genericAttachmentText: {
    color: '#2196F3',
    fontWeight: '500',
  },
});

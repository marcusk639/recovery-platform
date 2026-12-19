import React from 'react';
import {Linking, StyleSheet, Text} from 'react-native';
import {
  isMentionOf,
  splitMessageText,
  type NamedMember,
} from './groupChatRules';

type Props = {
  text: string;
  members: NamedMember[];
  currentUid: string | undefined;
};

/** Message text with styled mentions (highlighted when they name you) and links. */
export function MessageText({text, members, currentUid}: Props) {
  const parts = splitMessageText(text);
  if (parts.length === 0) {
    return null;
  }
  return (
    <>
      {parts.map((part, index) => {
        if (part.kind === 'mention') {
          const mentionsMe = isMentionOf(part.value, members, currentUid);
          return (
            <Text
              key={`mention-${index}`}
              style={mentionsMe ? styles.mentionHighlight : styles.mentionText}>
              {part.value}
            </Text>
          );
        }
        if (part.kind === 'url') {
          return (
            <Text
              key={`url-${index}`}
              style={styles.linkText}
              onPress={() => Linking.openURL(part.value)}>
              {part.value}
            </Text>
          );
        }
        return <Text key={`text-${index}`}>{part.value}</Text>;
      })}
    </>
  );
}

const styles = StyleSheet.create({
  mentionText: {
    fontWeight: 'bold',
    color: '#1E88E5', // Blue color for mentions
  },
  mentionHighlight: {
    fontWeight: 'bold',
    backgroundColor: '#FFF9C4', // Yellow highlight for self-mention
    color: '#1E88E5',
    borderRadius: 4,
    paddingHorizontal: 2,
  },
  linkText: {
    color: '#0D47A1',
    textDecorationLine: 'underline',
  },
});

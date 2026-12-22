import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MaterialDesignIconsIconName} from '@react-native-vector-icons/material-design-icons/static';

export type NavTileIcon =
  | {emoji: string}
  | {name: MaterialDesignIconsIconName; color: string; background: string};

export type NavTileProps = {
  label: string;
  icon: NavTileIcon;
  testID: string;
  onPress: () => void;
  disabled?: boolean;
  /** Overlaid on the icon's corner, e.g. an unread badge. */
  iconBadge?: React.ReactNode;
  /** Rendered below the label, e.g. a count badge or a status line. */
  children?: React.ReactNode;
};

function TileIcon({icon, badge}: {icon: NavTileIcon; badge?: React.ReactNode}) {
  const isEmoji = 'emoji' in icon;
  return (
    <View style={[styles.icon, !isEmoji && {backgroundColor: icon.background}]}>
      {isEmoji ? (
        <Text style={styles.emoji}>{icon.emoji}</Text>
      ) : (
        <Icon name={icon.name} size={24} color={icon.color} />
      )}
      {badge && <View style={styles.iconBadge}>{badge}</View>}
    </View>
  );
}

export function NavTile(props: NavTileProps) {
  const {label, icon, testID, onPress, disabled, iconBadge, children} = props;
  return (
    <TouchableOpacity
      style={[styles.tile, disabled && styles.dimmed]}
      onPress={onPress}
      disabled={disabled}
      testID={testID}>
      <TileIcon icon={icon} badge={iconBadge} />
      <Text style={styles.label}>{label}</Text>
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  dimmed: {
    opacity: 0.5,
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#E3F2FD',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  emoji: {
    fontSize: 24,
  },
  iconBadge: {
    position: 'absolute',
    top: -4,
    right: -8,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
  },
});

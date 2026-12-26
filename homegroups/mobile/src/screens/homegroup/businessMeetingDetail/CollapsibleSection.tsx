import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {shared} from './styles';

type Props = {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
};

/** A section card whose header opens and closes its content. */
export function CollapsibleSection({
  title,
  expanded,
  onToggle,
  children,
}: Props) {
  return (
    <View style={shared.section}>
      <TouchableOpacity style={styles.sectionHeader} onPress={onToggle}>
        <Text style={shared.sectionTitle}>{title}</Text>
        <Icon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={24}
          color="#757575"
        />
      </TouchableOpacity>
      {expanded && <View style={styles.sectionContent}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
  },
  sectionContent: {
    paddingBottom: 16,
  },
});

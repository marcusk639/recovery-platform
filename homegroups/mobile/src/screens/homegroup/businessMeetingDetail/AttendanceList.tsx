import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {attendeeId} from './meetingDetailRules';

type Member = {id: string; userId?: string; name?: string};

type Props = {
  members: Member[];
  attendees: string[] | undefined;
  isAdmin: boolean;
  onToggle: (userId: string) => void;
};

/** One checkbox row per member; only an admin can tick them. */
export function AttendanceList({members, attendees, isAdmin, onToggle}: Props) {
  return (
    <View>
      {members.map(member => {
        const isAttending = attendees?.includes(attendeeId(member));
        return (
          <TouchableOpacity
            key={member.id}
            style={styles.attendeeItem}
            onPress={() => isAdmin && onToggle(attendeeId(member))}
            disabled={!isAdmin}>
            <Icon
              name={isAttending ? 'checkbox-marked' : 'checkbox-blank-outline'}
              size={24}
              color={isAttending ? '#4CAF50' : '#BDBDBD'}
            />
            <Text style={styles.attendeeName}>{member.name}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  attendeeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  attendeeName: {
    fontSize: 14,
    color: '#212121',
    marginLeft: 12,
  },
});

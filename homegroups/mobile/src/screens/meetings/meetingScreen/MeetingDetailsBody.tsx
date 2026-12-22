import React from 'react';
import {
  Linking,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type {Location, Meeting} from '../../../types';
import {formatDataAsOf} from '../../../utils/formatDataAsOf';
import {detailsStyles as styles} from './detailsStyles';
import {
  detailsLocationName,
  directionsUrl,
  distanceText,
  formatAddress,
  formatDayAndTime,
} from './meetingScreenRules';

type Props = {
  meeting: Meeting;
  group: {name?: string} | null | undefined;
  from: Location | null;
  onCreateGroup: (meeting: Meeting) => void;
};

function LocationSection({meeting}: {meeting: Meeting}) {
  return (
    <View style={styles.detailsSection}>
      <Text style={styles.detailsLabel}>Location:</Text>
      <Text style={styles.detailsText}>{detailsLocationName(meeting)}</Text>
      {!meeting.online && (
        <Text style={styles.detailsSubtext}>{formatAddress(meeting)}</Text>
      )}
      {meeting.online && meeting.link && (
        <TouchableOpacity
          style={styles.linkButton}
          onPress={() => {
            Linking.openURL(meeting.link || '#');
          }}
          testID="meeting-details-join-link-button">
          <Text style={styles.linkButtonText}>Join Meeting</Text>
        </TouchableOpacity>
      )}
      {meeting.online && meeting.onlineNotes && (
        <Text style={styles.detailsNotes}>{meeting.onlineNotes}</Text>
      )}
    </View>
  );
}

function openDirections(meeting: Meeting) {
  const url = directionsUrl(meeting, Platform.OS);
  if (url) {
    Linking.openURL(url);
  }
}

type ActionsProps = Pick<Props, 'meeting' | 'onCreateGroup'>;

/** Create Group for a meeting with no group; directions for in-person ones. */
function DetailsActions({meeting, onCreateGroup}: ActionsProps) {
  return (
    <>
      {!meeting.groupId && (
        <View style={styles.detailsSection}>
          <TouchableOpacity
            style={styles.createGroupButton}
            onPress={() => onCreateGroup(meeting)}
            testID="meeting-details-create-group-button">
            <Text style={styles.createGroupButtonText}>Create Group</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* KNOWN BUG (kept from the original screen, follow-up PR): a lat or lng
          of exactly 0 renders the number 0 outside <Text>, which crashes
          React Native ("Text strings must be rendered within a <Text>"). */}
      {!meeting.online && meeting.lat && meeting.lng && (
        <View style={styles.detailsSection}>
          <TouchableOpacity
            style={styles.directionsButton}
            onPress={() => openDirections(meeting)}>
            <Text style={styles.directionsButtonText}>Get Directions</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
}

export function MeetingDetailsBody({
  meeting,
  group,
  from,
  onCreateGroup,
}: Props) {
  const dataAsOf = formatDataAsOf(meeting.dataAsOf);
  return (
    <ScrollView
      contentContainerStyle={styles.detailsScrollContent}
      style={styles.meetingDetailContent}>
      <Text style={styles.detailsName}>{meeting.name}</Text>

      {group && (
        <View style={styles.detailsSection}>
          <Text style={styles.detailsLabel}>Group:</Text>
          <Text style={styles.detailsText}>{group.name}</Text>
        </View>
      )}

      <View style={styles.detailsSection}>
        <Text style={styles.detailsLabel}>Time:</Text>
        <Text style={styles.detailsText}>{formatDayAndTime(meeting)}</Text>
      </View>

      <LocationSection meeting={meeting} />

      <View style={styles.detailsSection}>
        <Text style={styles.detailsLabel}>Type:</Text>
        <Text style={styles.detailsText}>{meeting.type}</Text>
        {dataAsOf ? <Text style={styles.detailsNotes}>{dataAsOf}</Text> : null}
      </View>

      {/* KNOWN BUG (kept from the original screen, follow-up PR): a lat or lng
          of exactly 0 renders the number 0 outside <Text>, which crashes
          React Native ("Text strings must be rendered within a <Text>"). */}
      {from && meeting.lat && meeting.lng && (
        <View style={styles.detailsSection}>
          <Text style={styles.detailsLabel}>Distance:</Text>
          <Text style={styles.detailsText}>
            {distanceText(meeting, from)} from your location
          </Text>
        </View>
      )}

      <DetailsActions meeting={meeting} onCreateGroup={onCreateGroup} />
    </ScrollView>
  );
}

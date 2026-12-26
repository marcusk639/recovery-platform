import React, {useRef} from 'react';
import {ActivityIndicator, Text, View} from 'react-native';
import MapView, {Marker, Region} from 'react-native-maps';
import type {Meeting} from '../../../types';
import {formatDayAndTime} from './meetingFinderRules';
import {styles} from './styles';

interface Props {
  mapRegion: Region | null;
  meetings: Meeting[];
  onMeetingPress: (meeting: Meeting) => void;
}

/**
 * The map mode: a marker per meeting with coordinates, or a spinner until
 * there is a region to show.
 */
export default function MeetingFinderMap({
  mapRegion,
  meetings,
  onMeetingPress,
}: Props) {
  const mapRef = useRef<MapView>(null);

  if (!mapRegion) {
    return (
      <View style={styles.mapPlaceholder}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.mapPlaceholderText}>Getting your location...</Text>
      </View>
    );
  }

  return (
    <MapView
      ref={mapRef}
      style={styles.map}
      region={mapRegion}
      showsUserLocation
      showsMyLocationButton
      testID="meeting-finder-map">
      {meetings
        .filter(m => m.lat && m.lng)
        .map(m => (
          <Marker
            key={m.id ?? m.name}
            coordinate={{latitude: m.lat!, longitude: m.lng!}}
            title={m.name}
            description={formatDayAndTime(m)}
            onCalloutPress={() => onMeetingPress(m)}
          />
        ))}
    </MapView>
  );
}

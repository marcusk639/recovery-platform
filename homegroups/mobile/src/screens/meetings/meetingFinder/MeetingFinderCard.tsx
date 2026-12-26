import React from 'react';
import {Linking, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Meeting} from '../../../types';
import {formatDataAsOf} from '../../../utils/formatDataAsOf';
import {formatAddress, formatDayAndTime} from './meetingFinderRules';
import {styles} from './styles';

interface Props {
  item: Meeting;
  isFav: boolean;
  distanceText: string;
  onPress: (meeting: Meeting) => void;
  onToggleFavorite: (meetingId: string) => void;
}

/**
 * One meeting in the list. A meeting with no Homegroups group links to the
 * get-listed page.
 */
export default function MeetingFinderCard({
  item,
  isFav,
  distanceText,
  onPress,
  onToggleFavorite,
}: Props) {
  const isExternal = !item.groupId;

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPress(item)}
      testID={`meeting-card-${item.id ?? item.name}`}>
      {/* Header row */}
      <View style={styles.cardHeader}>
        <View style={styles.typeBadge}>
          <Text style={styles.typeBadgeText}>{item.type || 'AA'}</Text>
        </View>
        <Text style={styles.cardName} numberOfLines={1}>
          {item.name}
        </Text>
        <TouchableOpacity
          onPress={() => onToggleFavorite(item.id ?? '')}
          hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
          testID={`favorite-btn-${item.id}`}>
          <Icon
            name={isFav ? 'star' : 'star-outline'}
            size={22}
            color={isFav ? '#FFC107' : '#BDBDBD'}
          />
        </TouchableOpacity>
      </View>

      {/* Day + time */}
      <Text style={styles.cardDayTime}>{formatDayAndTime(item)}</Text>

      {/* Format badge */}
      {item.format ? (
        <Text style={styles.cardFormat}>{item.format}</Text>
      ) : null}

      {formatDataAsOf(item.dataAsOf) ? (
        <Text style={styles.cardFormat}>{formatDataAsOf(item.dataAsOf)}</Text>
      ) : null}

      {/* Address / Online + Distance */}
      <View style={styles.cardFooter}>
        <View style={styles.cardAddressRow}>
          <Icon
            name={item.online ? 'laptop' : 'map-marker-outline'}
            size={14}
            color="#757575"
            style={styles.cardAddressIcon}
          />
          <Text style={styles.cardAddress} numberOfLines={2}>
            {formatAddress(item)}
          </Text>
        </View>
        {distanceText ? (
          <Text style={styles.cardDistance}>{distanceText}</Text>
        ) : null}
        <TouchableOpacity
          onPress={() => onPress(item)}
          hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
          <Icon name="chevron-right" size={20} color="#9E9E9E" />
        </TouchableOpacity>
      </View>

      {/* External meeting CTA */}
      {isExternal && (
        <TouchableOpacity
          style={styles.externalCta}
          onPress={() =>
            Linking.openURL('https://recoveryconnect.app/get-listed')
          }
          testID={`external-cta-${item.id}`}>
          <Icon name="plus-circle-outline" size={14} color="#2196F3" />
          <Text style={styles.externalCtaText}>
            Is this your group? Get it on Homegroups
          </Text>
          <Icon name="chevron-right" size={14} color="#2196F3" />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

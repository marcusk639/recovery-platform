import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import UnreadBadge from '../../../components/common/UnreadBadge';
import {FEATURE_FLAGS} from '../../../config/featureFlags';
import {NavTile, type NavTileProps} from './NavTile';
import type {GoTo} from './useGroupOverviewNavigation';
import type {GroupScopedRoute} from './useGroupOverviewNavigation';
import type {MaterialDesignIconsIconName} from '@react-native-vector-icons/material-design-icons/static';

export type NavTilesGridProps = {
  isMember: boolean;
  isAdmin: boolean;
  isSecretaryOrAdmin: boolean;
  canDonate: boolean;
  chatUnreadCount: number;
  pendingReportCount: number;
  goTo: GoTo;
  goToPremium: (screen: GroupScopedRoute) => void;
  onInvite: () => void;
};

type TileSpec = NavTileProps & {key: string; visible: boolean};

function buildTiles(p: NavTilesGridProps): TileSpec[] {
  const member = p.isMember;
  const secretary = p.isMember && p.isSecretaryOrAdmin;
  const flags = FEATURE_FLAGS;
  const tile = (
    key: string,
    label: string,
    icon: NavTileProps['icon'],
    onPress: () => void,
    visible = true,
    extra: Partial<NavTileProps> = {},
  ): TileSpec => ({
    key,
    label,
    icon,
    onPress,
    visible,
    testID: `group-overview-${key}-tile`,
    ...extra,
  });
  const mdi = (
    name: MaterialDesignIconsIconName,
    color: string,
    background: string,
  ) => ({
    name,
    color,
    background,
  });

  return [
    tile('members', 'Members', {emoji: '👥'}, () => p.goTo('GroupMembers')),
    tile('announcements', 'Announcements', {emoji: '📢'}, () =>
      p.goToPremium('GroupAnnouncements'),
    ),
    tile('treasury', 'Treasury', {emoji: '💰'}, () =>
      p.goToPremium('GroupTreasury'),
    ),
    tile(
      'donation',
      'Donate',
      {emoji: '💝'},
      () => p.goTo('GroupDonation'),
      true,
      {
        disabled: !p.canDonate,
        children: !p.canDonate && (
          <Text style={styles.subtext}>Not available</Text>
        ),
      },
    ),
    tile('schedule', 'Meetings', {emoji: '📅'}, () => p.goTo('GroupSchedule')),
    tile('chat', 'Chat', {emoji: '💬'}, () => p.goTo('GroupChat'), member, {
      iconBadge: <UnreadBadge count={p.chatUnreadCount} size="small" />,
    }),
    tile('invite', 'Invite', {emoji: '✉️'}, p.onInvite, member),
    tile(
      'literature',
      'Literature',
      {emoji: '📚'},
      () => p.goTo('GroupLiterature'),
      true,
      {
        disabled: true,
        children: <Text style={styles.subtext}>Coming soon</Text>,
      },
    ),
    tile('sponsors', 'Sponsors', {emoji: '🤝'}, () => p.goTo('GroupSponsors')),
    tile('service-positions', 'Service Positions', {emoji: '🧑‍🤝‍🧑'}, () =>
      p.goTo('GroupServicePositions'),
    ),
    tile('business-meetings', 'Business Meetings', {emoji: '📋'}, () =>
      p.goTo('BusinessMeetingsList'),
    ),
    tile(
      'phone-list',
      'Phone List',
      {emoji: '📞'},
      () => p.goTo('GroupPhoneList'),
      member,
    ),
    tile(
      'milestones',
      'Milestones',
      {emoji: '🏅'},
      () => p.goTo('GroupMilestones'),
      member,
    ),
    tile(
      'conscience',
      'Group Conscience',
      mdi('vote', '#3F51B5', '#E8EAF6'),
      () => p.goTo('GroupConscience'),
      member,
    ),
    tile(
      'secretary-toolkit',
      'Secretary Toolkit',
      mdi('clipboard-check', '#7B1FA2', '#F3E5F5'),
      () => p.goTo('SecretaryToolkit'),
      secretary,
    ),
    tile(
      'resources',
      'Resources',
      mdi('folder-multiple-outline', '#388E3C', '#E8F5E9'),
      () => p.goTo('GroupResourceLibrary'),
      member && flags.SHOW_V4_CONTENT_GROUP_RESOURCES,
    ),
    tile(
      'moderation',
      'Moderation',
      mdi('shield-alert', '#FF9800', '#FFF3E0'),
      () => p.goTo('ModerationQueue'),
      p.isAdmin,
      {
        children: p.pendingReportCount > 0 && (
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{p.pendingReportCount}</Text>
          </View>
        ),
      },
    ),
    tile(
      'bylaws',
      'Guidelines',
      mdi('file-document-outline', '#388E3C', '#E8F5E9'),
      () => p.goTo('GroupBylaws'),
      member && flags.SHOW_V4_GOVERNANCE_BYLAWS,
    ),
    tile(
      'minutes-archive',
      'Minutes',
      mdi('notebook-outline', '#BF360C', '#FBE9E7'),
      () => p.goTo('MinutesArchive'),
      secretary,
    ),
    tile(
      'gsr-report',
      'GSR Report',
      mdi('file-chart-outline', '#3949AB', '#E8EAF6'),
      () => p.goTo('IntergroupReportHistory'),
      p.isAdmin && flags.SHOW_V4_GOVERNANCE_GSR_REPORT,
    ),
  ];
}

export function NavTilesGrid(props: NavTilesGridProps) {
  return (
    <View style={styles.grid}>
      {buildTiles(props)
        .filter(t => t.visible)
        .map(({key, visible: _visible, ...tileProps}) => (
          <NavTile key={key} {...tileProps} />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: 12,
    marginBottom: 12,
  },
  subtext: {
    fontSize: 11,
    color: '#9E9E9E',
    marginTop: 2,
  },
  countBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: '#FF9800',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  countBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});

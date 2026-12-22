import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MaterialDesignIconsIconName} from '@react-native-vector-icons/material-design-icons/static';
import type {TreasurerHandoff} from '../../../types/domain/treasurer-handoff';

type Handoff = Pick<
  TreasurerHandoff,
  'id' | 'previousTreasurerName' | 'newTreasurerName'
>;

type SectionProps = {
  handoffs: Handoff[];
  icon: MaterialDesignIconsIconName;
  iconColor: string;
  title: string;
  /** Rendered as its own child, so a missing name (legacy docs) draws nothing. */
  name: (handoff: Handoff) => string | null | undefined;
  message: string;
  actionLabel: string;
  chevronColor: string;
  onPress: (handoffId: string) => void;
};

function HandoffAlertSection(props: SectionProps) {
  if (props.handoffs.length === 0) {
    return null;
  }
  return (
    <View style={styles.handoffAlertSection}>
      <View style={styles.handoffAlertHeader}>
        <Icon name={props.icon} size={20} color={props.iconColor} />
        <Text style={styles.handoffAlertTitle}>{props.title}</Text>
      </View>
      {props.handoffs.map(handoff => (
        <TouchableOpacity
          key={handoff.id}
          style={styles.handoffAlertCard}
          onPress={() => props.onPress(handoff.id)}>
          <Text style={styles.handoffAlertText}>
            {props.name(handoff)}
            {props.message}
          </Text>
          <View style={styles.handoffAlertAction}>
            <Text style={styles.handoffAlertActionText}>
              {props.actionLabel}
            </Text>
            <Icon name="chevron-right" size={16} color={props.chevronColor} />
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

type Props = {
  pending: Handoff[];
  accepted: Handoff[];
  onReview: (handoffId: string) => void;
  onComplete: (handoffId: string) => void;
};

/**
 * Handoffs addressed to the signed-in user for this group: requests to
 * review, then accepted ones waiting for the outgoing treasurer to finish.
 */
export function HandoffAlerts({
  pending,
  accepted,
  onReview,
  onComplete,
}: Props) {
  return (
    <>
      <HandoffAlertSection
        handoffs={pending}
        icon="account-switch"
        iconColor="#FF9800"
        title="Pending Handoff Request"
        name={h => h.previousTreasurerName}
        message=" wants to transfer the treasurer role to you"
        actionLabel="Review Request"
        chevronColor="#1976D2"
        onPress={onReview}
      />
      <HandoffAlertSection
        handoffs={accepted}
        icon="check-circle"
        iconColor="#4CAF50"
        title="Ready to Complete Handoff"
        name={h => h.newTreasurerName}
        message=" has accepted. Complete the transfer."
        actionLabel="Complete Handoff"
        chevronColor="#4CAF50"
        onPress={onComplete}
      />
    </>
  );
}

const styles = StyleSheet.create({
  handoffAlertSection: {
    marginHorizontal: 16,
    marginBottom: 16,
  },
  handoffAlertHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  handoffAlertTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#424242',
    marginLeft: 8,
  },
  handoffAlertCard: {
    backgroundColor: '#FFF8E1',
    borderRadius: 8,
    padding: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  handoffAlertText: {
    fontSize: 14,
    color: '#424242',
    marginBottom: 8,
  },
  handoffAlertAction: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  handoffAlertActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1976D2',
    marginRight: 4,
  },
});

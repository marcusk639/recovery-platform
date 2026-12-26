import React from 'react';
import {View, Text, TouchableOpacity, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import UserImage from '../../../components/UserImage';
import {formatSponsorshipDate, SponsorshipRequest} from './mySponsorshipsRules';
import {styles} from './styles';

type RequestsToMeProps = {
  pendingRequestsToMe: SponsorshipRequest[];
  processingRequest: string | null;
  onAccept: (request: SponsorshipRequest) => void;
  onDecline: (request: SponsorshipRequest) => void;
};

/** Pending Requests TO Me (I'm the potential sponsor). */
export function RequestsToMeSection({
  pendingRequestsToMe,
  processingRequest,
  onAccept,
  onDecline,
}: RequestsToMeProps) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="account-clock" size={24} color="#FF9800" />
        <Text style={styles.sectionTitle}>Sponsorship Requests</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{pendingRequestsToMe.length}</Text>
        </View>
      </View>

      {pendingRequestsToMe.map(request => (
        <View key={request.id} style={styles.requestCard}>
          <View style={styles.requestHeader}>
            <UserImage
              displayName={request.sponseeName}
              style={styles.requestAvatar}
            />
            <View style={styles.requestInfo}>
              <Text style={styles.requestName}>{request.sponseeName}</Text>
              <Text style={styles.requestDate}>
                Requested {formatSponsorshipDate(request.createdAt)}
              </Text>
            </View>
          </View>

          {request.message && (
            <View style={styles.messageContainer}>
              <Text style={styles.messageLabel}>Message:</Text>
              <Text style={styles.messageText}>{request.message}</Text>
            </View>
          )}

          <View style={styles.requestActions}>
            <TouchableOpacity
              style={styles.declineButton}
              onPress={() => onDecline(request)}
              disabled={processingRequest === request.id}>
              <Text style={styles.declineButtonText}>Decline</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.acceptButton}
              onPress={() => onAccept(request)}
              disabled={processingRequest === request.id}>
              {processingRequest === request.id ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.acceptButtonText}>Accept</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );
}

/** Pending Requests FROM Me (I'm seeking a sponsor). */
export function RequestsFromMeSection({
  pendingRequestsFromMe,
}: {
  pendingRequestsFromMe: SponsorshipRequest[];
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="send-clock" size={24} color="#9E9E9E" />
        <Text style={styles.sectionTitle}>My Pending Requests</Text>
      </View>

      {pendingRequestsFromMe.map(request => (
        <View key={request.id} style={styles.pendingCard}>
          <Icon name="clock-outline" size={20} color="#FF9800" />
          <View style={styles.pendingInfo}>
            <Text style={styles.pendingText}>Waiting for response...</Text>
            <Text style={styles.pendingDate}>
              Sent {formatSponsorshipDate(request.createdAt)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

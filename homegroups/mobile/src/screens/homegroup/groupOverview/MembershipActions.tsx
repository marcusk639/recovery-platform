import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {
  isMember: boolean;
  isAdmin: boolean;
  hasPendingRequest: boolean;
  joining: boolean;
  leaving: boolean;
  requesting: boolean;
  onJoin: () => void;
  onLeave: () => void;
  onRequestAdmin: () => void;
};

function AdminRequestStatus(props: {
  pending: boolean;
  requesting: boolean;
  onRequest: () => void;
}) {
  if (props.pending) {
    return (
      <View style={styles.pending}>
        <Icon name="clock-outline" size={16} color="#FF9800" />
        <Text style={styles.pendingText}>Admin request pending</Text>
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={styles.requestLink}
      onPress={props.onRequest}
      disabled={props.requesting}
      testID="group-overview-request-admin-link">
      {props.requesting ? (
        <ActivityIndicator size="small" color="#757575" />
      ) : (
        <View style={styles.requestContent}>
          <Icon name="shield-account-outline" size={16} color="#757575" />
          <Text style={styles.requestText}>Request Admin Access</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export function MembershipActions(props: Props) {
  if (!props.isMember) {
    return (
      <TouchableOpacity
        style={[styles.button, styles.join]}
        onPress={props.onJoin}
        disabled={props.joining}
        testID="group-overview-join-button">
        {props.joining ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.joinText}>Join Group</Text>
        )}
      </TouchableOpacity>
    );
  }

  return (
    <>
      <TouchableOpacity
        style={[styles.button, styles.leave]}
        onPress={props.onLeave}
        disabled={props.leaving}
        testID="group-overview-leave-button">
        {props.leaving ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.leaveText}>Leave Group</Text>
        )}
      </TouchableOpacity>
      {!props.isAdmin && (
        <AdminRequestStatus
          pending={props.hasPendingRequest}
          requesting={props.requesting}
          onRequest={props.onRequestAdmin}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    margin: 16,
    marginTop: 4,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 32,
  },
  join: {
    backgroundColor: '#2196F3',
  },
  joinText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 16,
  },
  leave: {
    backgroundColor: '#FFEBEE',
  },
  leaveText: {
    color: '#F44336',
    fontWeight: '600',
    fontSize: 16,
  },
  requestLink: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  requestContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  requestText: {
    color: '#757575',
    fontSize: 14,
    textDecorationLine: 'underline',
  },
  pending: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: '#FFF8E1',
    borderRadius: 6,
  },
  pendingText: {
    color: '#FF9800',
    fontSize: 14,
    fontStyle: 'italic',
  },
});

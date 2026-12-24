import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {Button} from '../../../components/common/Button';
import {styles} from './styles';

function ReportUserButton({onPress}: {onPress: () => void}) {
  return (
    <TouchableOpacity style={styles.reportButton} onPress={onPress}>
      <Icon name="flag" size={20} color="#FF9800" />
      <Text style={styles.reportButtonText}>Report User</Text>
    </TouchableOpacity>
  );
}

type Props = {
  isViewingOwnProfile: boolean;
  isCurrentUserAdmin: boolean;
  /** An admin viewing another member. */
  showAdminActions: boolean;
  memberIsAdmin: boolean | undefined;
  busy: boolean;
  onMessage: () => void;
  onReport: () => void;
  onMakeAdmin: () => void;
  onRemoveAdmin: () => void;
  onRemoveMember: () => void;
};

/**
 * Message and Report User for another member; admins get Make Admin or
 * Remove Admin Status, Remove from Group, and Report User in their section
 * instead of the plain one.
 */
export function MemberActions(props: Props) {
  const {isViewingOwnProfile, isCurrentUserAdmin, busy} = props;
  return (
    <>
      {/* Direct Message Button - Only show for other members */}
      {!isViewingOwnProfile && (
        <View style={styles.infoSection}>
          <Button
            title="Message"
            onPress={props.onMessage}
            loading={busy}
            disabled={busy}
            style={styles.actionButton}
          />
        </View>
      )}

      {/* Report User Button - Only show for other members */}
      {!isViewingOwnProfile && !isCurrentUserAdmin && (
        <View style={styles.reportSection}>
          <ReportUserButton onPress={props.onReport} />
        </View>
      )}

      {props.showAdminActions && (
        <View style={styles.actionsSection}>
          <Text style={styles.actionsSectionTitle}>Admin Actions</Text>

          {props.memberIsAdmin ? (
            <Button
              title="Remove Admin Status"
              onPress={props.onRemoveAdmin}
              loading={busy}
              disabled={busy}
              variant="outline"
              style={styles.actionButton}
            />
          ) : (
            <Button
              title="Make Admin"
              onPress={props.onMakeAdmin}
              loading={busy}
              disabled={busy}
              style={styles.actionButton}
            />
          )}

          <Button
            title="Remove from Group"
            onPress={props.onRemoveMember}
            loading={busy}
            disabled={busy}
            variant="outline"
            style={styles.removeButton}
            textStyle={styles.removeButtonText}
          />

          <ReportUserButton onPress={props.onReport} />
        </View>
      )}
    </>
  );
}

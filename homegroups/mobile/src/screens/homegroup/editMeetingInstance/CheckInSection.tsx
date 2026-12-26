import React from 'react';
import {Text, TouchableOpacity, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

type Props = {
  inCheckInWindow: boolean;
  checkedIn: boolean;
  isCheckingIn: boolean;
  attendeeCount: number | undefined;
  onCheckIn: () => void;
};

/** V2.2: the check-in button and attendee count, shown during the window. */
const CheckInSection: React.FC<Props> = ({
  inCheckInWindow,
  checkedIn,
  isCheckingIn,
  attendeeCount,
  onCheckIn,
}) => (
  <>
    {inCheckInWindow && (
      <TouchableOpacity
        style={[
          styles.checkInButton,
          (checkedIn || isCheckingIn) && styles.checkInButtonDisabled,
        ]}
        onPress={onCheckIn}
        disabled={checkedIn || isCheckingIn}
        testID="check-in-button">
        {isCheckingIn ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Icon
              name={checkedIn ? 'check-circle' : 'hand-wave'}
              size={20}
              color="#FFFFFF"
            />
            <Text style={styles.checkInButtonText}>
              {checkedIn ? 'Checked In!' : "I'm Here"}
            </Text>
          </>
        )}
      </TouchableOpacity>
    )}
    {inCheckInWindow && (
      <Text style={styles.attendeeCountText}>
        {attendeeCount
          ? `${attendeeCount} member(s) checked in`
          : 'Be the first to check in!'}
      </Text>
    )}
  </>
);

export default CheckInSection;

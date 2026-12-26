import React from 'react';
import {View, Text, TouchableOpacity, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {ConscienceVoteDocument} from '../../../types/schema';
import {formatVoteDate} from './groupConscienceRules';
import {styles} from './styles';

type Props = {
  vote: ConscienceVoteDocument;
  currentUser: {uid: string} | null;
  isCasting: boolean;
  isAdmin: boolean;
  onCast: (voteId: string, option: string) => void;
  onClose: (voteId: string, voteTitle: string) => void;
};

/** An open vote: its options to cast, the member's choice, hidden results. */
const OpenVoteCard: React.FC<Props> = ({
  vote,
  currentUser,
  isCasting,
  isAdmin,
  onCast,
  onClose,
}) => {
  const myVote = currentUser ? vote.votes?.[currentUser.uid] : undefined;

  return (
    <View style={styles.voteCard} testID={`vote-${vote.id}`}>
      <View style={styles.voteHeader}>
        <View style={styles.statusBadge}>
          <Text style={styles.statusBadgeText}>OPEN</Text>
        </View>
        <Text style={styles.voteDate}>{formatVoteDate(vote.openedAt)}</Text>
      </View>

      <Text style={styles.voteTitle}>{vote.title}</Text>

      {vote.description ? (
        <Text style={styles.voteDescription}>{vote.description}</Text>
      ) : null}

      {vote.quorumRequired ? (
        <Text style={styles.quorumText}>
          Quorum required: {vote.quorumRequired} votes
        </Text>
      ) : null}

      <Text style={styles.optionsLabel}>Cast your vote:</Text>

      {vote.options.map(option => {
        const isSelected = myVote === option;
        return (
          <TouchableOpacity
            key={option}
            style={[
              styles.optionButton,
              isSelected && styles.optionButtonSelected,
            ]}
            onPress={() => onCast(vote.id, option)}
            disabled={isCasting}
            testID={`option-${vote.id}-${option}`}>
            <View style={styles.optionContent}>
              <View
                style={[
                  styles.radioCircle,
                  isSelected && styles.radioCircleSelected,
                ]}>
                {isSelected && <View style={styles.radioInner} />}
              </View>
              <Text
                style={[
                  styles.optionText,
                  isSelected && styles.optionTextSelected,
                ]}>
                {option}
              </Text>
            </View>
            {isCasting && isSelected && (
              <ActivityIndicator size="small" color="#2196F3" />
            )}
          </TouchableOpacity>
        );
      })}

      {myVote && (
        <Text style={styles.myVoteText}>
          Your vote: <Text style={styles.myVoteOption}>{myVote}</Text> (tap
          another option to change)
        </Text>
      )}

      {/* Vote count is hidden while open */}
      <Text style={styles.hiddenCountText}>
        Results hidden until vote is closed
      </Text>

      {isAdmin && (
        <TouchableOpacity
          style={styles.closeVoteButton}
          onPress={() => onClose(vote.id, vote.title)}
          testID={`close-vote-${vote.id}`}>
          <Icon
            name="lock"
            size={14}
            color="#FF5722"
            style={styles.iconSpacer}
          />
          <Text style={styles.closeVoteButtonText}>Close & Reveal Results</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

export default OpenVoteCard;

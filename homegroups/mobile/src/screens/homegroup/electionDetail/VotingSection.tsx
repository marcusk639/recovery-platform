import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import type {ElectionNominee} from '../../../types/schema';
import {styles} from './styles';

type Props = {
  nonWithdrawnNominees: ElectionNominee[];
  myVote: string | undefined;
  isAdmin: boolean;
  submitting: boolean;
  handleCastVote: (nomineeUserId: string) => Promise<void>;
  handleCloseElection: (assignWinner: boolean) => void;
};

/** Voting open: the ballot (my vote selected) and the admin close actions. */
const VotingSection: React.FC<Props> = ({
  nonWithdrawnNominees,
  myVote,
  isAdmin,
  submitting,
  handleCastVote,
  handleCloseElection,
}) => (
  <>
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Cast Your Vote</Text>
      {nonWithdrawnNominees.map(nominee => {
        const isSelected = myVote === nominee.userId;
        return (
          <TouchableOpacity
            key={nominee.userId}
            style={[styles.voteOption, isSelected && styles.voteOptionSelected]}
            onPress={() => handleCastVote(nominee.userId)}
            disabled={submitting}
            testID={`vote-option-${nominee.userId}`}>
            <View style={styles.voteOptionContent}>
              <View
                style={[
                  styles.radioCircle,
                  isSelected && styles.radioCircleSelected,
                ]}>
                {isSelected && <View style={styles.radioInner} />}
              </View>
              <View>
                <Text
                  style={[
                    styles.voteNomineeName,
                    isSelected && styles.voteNomineeNameSelected,
                  ]}>
                  {nominee.displayName}
                </Text>
                {nominee.nomineeStatement ? (
                  <Text style={styles.voteNomineeStatement} numberOfLines={2}>
                    "{nominee.nomineeStatement}"
                  </Text>
                ) : null}
              </View>
            </View>
          </TouchableOpacity>
        );
      })}
      {myVote && (
        <Text style={styles.votedHint}>You voted — tap another to change</Text>
      )}
    </View>

    {isAdmin && (
      <View style={styles.adminSection}>
        <Text style={styles.adminSectionTitle}>Admin Actions</Text>
        <TouchableOpacity
          style={styles.adminButton}
          onPress={() => handleCloseElection(false)}
          disabled={submitting}>
          <Text style={styles.adminButtonText}>
            Close Election &amp; Reveal Results
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.adminButton, styles.adminButtonGreen]}
          onPress={() => handleCloseElection(true)}
          disabled={submitting}>
          <Text style={styles.adminButtonText}>
            Close &amp; Auto-Assign Winner
          </Text>
        </TouchableOpacity>
      </View>
    )}
  </>
);

export default VotingSection;

import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ElectionDocument, ElectionNominee} from '../../../types/schema';
import {voteShare} from './electionDetailRules';
import {styles} from './styles';

type Props = {
  election: ElectionDocument;
  result: NonNullable<ElectionDocument['result']>;
  nonWithdrawnNominees: ElectionNominee[];
  isAdmin: boolean;
  submitting: boolean;
  handleAssignWinner: () => Promise<void>;
};

/**
 * Closed with a result: the winner or tie banner, each nominee's count and
 * share, and the admin's assign-winner action or the assigned banner.
 */
const ResultsSection: React.FC<Props> = ({
  election,
  result,
  nonWithdrawnNominees,
  isAdmin,
  submitting,
  handleAssignWinner,
}) => (
  <>
    {/* Winner / Tie banner */}
    {result.tied ? (
      <View style={styles.tieBanner}>
        <Icon name="equal" size={20} color="#E65100" style={styles.tieIcon} />
        <Text style={styles.tieBannerText}>
          Election tied — admin will determine next steps
        </Text>
      </View>
    ) : (
      <View style={styles.winnerBanner}>
        <Icon
          name="check-circle"
          size={20}
          color="#4CAF50"
          style={styles.winnerIcon}
        />
        <Text style={styles.winnerBannerText}>
          {result.winnerName} elected as {election.positionName}
        </Text>
      </View>
    )}

    {/* Vote counts */}
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Results</Text>
      {nonWithdrawnNominees.map(nominee => {
        const {count, pct} = voteShare(election.result, nominee.userId);
        const isWinner = election.result?.winnerId === nominee.userId;
        return (
          <View key={nominee.userId} style={styles.resultRow}>
            <Text
              style={[styles.resultName, isWinner && styles.resultNameWinner]}>
              {nominee.displayName}
            </Text>
            <View style={styles.resultBarContainer}>
              <View
                style={[
                  styles.resultBar,
                  {width: `${pct}%`},
                  isWinner && styles.resultBarWinner,
                ]}
              />
            </View>
            <Text style={styles.resultCount}>
              {count} ({pct}%)
            </Text>
          </View>
        );
      })}
      <Text style={styles.resultFooter}>
        {result.totalVotes} of {result.totalEligible} members voted
      </Text>
    </View>

    {/* Admin: Assign Winner */}
    {isAdmin && !result.tied && !election.winnerAssigned && (
      <View style={styles.adminSection}>
        <TouchableOpacity
          style={[styles.adminButton, styles.adminButtonGreen]}
          onPress={handleAssignWinner}
          disabled={submitting}>
          <Text style={styles.adminButtonText}>Assign Winner to Position</Text>
        </TouchableOpacity>
      </View>
    )}
    {election.winnerAssigned && (
      <View style={styles.assignedBanner}>
        <Icon
          name="check"
          size={16}
          color="#4CAF50"
          style={styles.assignedIcon}
        />
        <Text style={styles.assignedBannerText}>
          Winner assigned to position
        </Text>
      </View>
    )}
  </>
);

export default ResultsSection;

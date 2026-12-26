import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {ConscienceVoteDocument} from '../../../types/schema';
import {formatVoteDate, optionTally} from './groupConscienceRules';
import {styles} from './styles';
import {closedVoteStyles} from './closedVoteStyles';

type Props = {
  vote: ConscienceVoteDocument;
};

/** A closed vote's results: winner or tie, per-option counts, turnout. */
const ClosedVoteCard: React.FC<Props> = ({vote}) => {
  const result = vote.result;
  if (!result) {
    return null;
  }

  return (
    <View
      style={[styles.voteCard, closedVoteStyles.voteCardClosed]}
      testID={`vote-closed-${vote.id}`}>
      <View style={styles.voteHeader}>
        <View style={[styles.statusBadge, closedVoteStyles.statusBadgeClosed]}>
          <Text style={styles.statusBadgeText}>CLOSED</Text>
        </View>
        {vote.closedAt && (
          <Text style={styles.voteDate}>{formatVoteDate(vote.closedAt)}</Text>
        )}
      </View>

      <Text style={styles.voteTitle}>{vote.title}</Text>

      {result.winner ? (
        <View style={closedVoteStyles.winnerBanner}>
          <Icon
            name="check-circle"
            size={18}
            color="#4CAF50"
            style={styles.iconSpacer}
          />
          <Text style={styles.winnerText}>
            Result: <Text style={styles.winnerOption}>{result.winner}</Text>
          </Text>
        </View>
      ) : (
        <View style={closedVoteStyles.tieBanner}>
          <Icon
            name="equal"
            size={18}
            color="#FF9800"
            style={styles.iconSpacer}
          />
          <Text style={closedVoteStyles.tieText}>No clear winner (tie)</Text>
        </View>
      )}

      {/* Vote counts */}
      {vote.options.map(option => {
        const {count, pct} = optionTally(result, option);
        const isWinner = result.winner === option;

        return (
          <View key={option} style={closedVoteStyles.resultRow}>
            <Text
              style={[
                closedVoteStyles.resultOption,
                isWinner && closedVoteStyles.resultOptionWinner,
              ]}>
              {option}
            </Text>
            <View style={closedVoteStyles.resultBarContainer}>
              <View
                style={[
                  closedVoteStyles.resultBar,
                  {width: `${pct}%`},
                  isWinner && closedVoteStyles.resultBarWinner,
                ]}
              />
            </View>
            <Text style={closedVoteStyles.resultCount}>
              {count} ({pct}%)
            </Text>
          </View>
        );
      })}

      <View style={closedVoteStyles.resultFooter}>
        <Text style={closedVoteStyles.resultFooterText}>
          {result.totalVotes} of {result.totalEligible} members voted
          {result.quorumMet ? '' : ' — quorum not met'}
        </Text>
      </View>
    </View>
  );
};

export default ClosedVoteCard;

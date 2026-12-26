import {StyleSheet} from 'react-native';

/** Closed-vote additions: the badge, winner or tie banner and result rows. */
export const closedVoteStyles = StyleSheet.create({
  voteCardClosed: {
    borderLeftColor: '#9E9E9E',
    backgroundColor: '#FAFAFA',
  },
  statusBadgeClosed: {
    backgroundColor: '#9E9E9E',
  },
  winnerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    borderRadius: 6,
    padding: 10,
    marginBottom: 12,
  },
  tieBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8E1',
    borderRadius: 6,
    padding: 10,
    marginBottom: 12,
  },
  tieText: {
    fontSize: 14,
    color: '#E65100',
    fontWeight: '600',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  resultOption: {
    fontSize: 14,
    color: '#424242',
    width: 70,
    flexShrink: 0,
  },
  resultOptionWinner: {
    fontWeight: '700',
    color: '#2E7D32',
  },
  resultBarContainer: {
    flex: 1,
    height: 12,
    backgroundColor: '#E0E0E0',
    borderRadius: 6,
    marginHorizontal: 8,
    overflow: 'hidden',
  },
  resultBar: {
    height: '100%',
    backgroundColor: '#BDBDBD',
    borderRadius: 6,
  },
  resultBarWinner: {
    backgroundColor: '#4CAF50',
  },
  resultCount: {
    fontSize: 13,
    color: '#757575',
    width: 60,
    textAlign: 'right',
  },
  resultFooter: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
  },
  resultFooterText: {
    fontSize: 12,
    color: '#9E9E9E',
    textAlign: 'center',
  },
});

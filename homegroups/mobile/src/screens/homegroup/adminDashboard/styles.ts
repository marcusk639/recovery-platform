import {StyleSheet} from 'react-native';

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#757575',
  },
  inlineLoadingContainer: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorText: {
    fontSize: 14,
    color: '#D32F2F',
    textAlign: 'center',
    marginTop: 12,
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: '#1976D2',
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 6,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  periodSelectorContainer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  periodButton: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
    marginHorizontal: 4,
  },
  periodButtonActive: {
    backgroundColor: '#1976D2',
  },
  periodButtonText: {
    fontSize: 13,
    color: '#757575',
    fontWeight: '500',
  },
  periodButtonTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  scrollContainer: {
    flex: 1,
  },
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    margin: 12,
    marginBottom: 0,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#212121',
    marginLeft: 8,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  metricCard: {
    flex: 1,
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  metricCardGreen: {
    backgroundColor: '#E8F5E9',
  },
  metricCardRed: {
    backgroundColor: '#FFEBEE',
  },
  metricValue: {
    fontSize: 24,
    fontWeight: '700',
    color: '#212121',
    marginBottom: 4,
  },
  metricValueGreen: {
    color: '#2E7D32',
  },
  metricValueRed: {
    color: '#C62828',
  },
  metricLabel: {
    fontSize: 12,
    color: '#757575',
    textAlign: 'center',
  },
  singleMetricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
    marginTop: 4,
  },
  metricValueInline: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
  },
  treasuryBalanceContainer: {
    alignItems: 'center',
    paddingVertical: 12,
    marginBottom: 12,
    backgroundColor: '#FFF8E1',
    borderRadius: 8,
  },
  treasuryBalanceLabel: {
    fontSize: 12,
    color: '#F57C00',
    fontWeight: '500',
    marginBottom: 4,
  },
  treasuryBalanceValue: {
    fontSize: 32,
    fontWeight: '700',
    color: '#E65100',
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 16,
    marginTop: 4,
  },
  footerText: {
    fontSize: 12,
    color: '#BDBDBD',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 80,
  },
  emptyText: {
    fontSize: 14,
    color: '#BDBDBD',
    marginTop: 12,
  },
  donationCallout: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    backgroundColor: '#E8F5E9',
    borderRadius: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#388E3C',
    padding: 14,
  },
  donationCalloutContent: {
    gap: 4,
  },
  donationCalloutTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1B5E20',
  },
  donationCalloutBody: {
    fontSize: 12,
    color: '#2E7D32',
    lineHeight: 17,
  },
  donationCalloutCta: {
    fontSize: 12,
    fontWeight: '600',
    color: '#388E3C',
    marginTop: 4,
  },
});

export const engagementStyles = StyleSheet.create({
  progressRow: {
    marginBottom: 12,
  },
  progressLabel: {
    fontSize: 12,
    color: '#424242',
    marginBottom: 4,
    fontWeight: '500',
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#F0F0F0',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 2,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#E91E63',
    borderRadius: 4,
  },
  progressFraction: {
    fontSize: 11,
    color: '#757575',
  },
  engagementSubtext: {
    fontSize: 11,
    color: '#9E9E9E',
    marginTop: 8,
  },
  availabilityNote: {
    fontSize: 11,
    color: '#9E9E9E',
    fontStyle: 'italic',
    marginTop: 4,
  },
});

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
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#757575',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212121',
  },
  backButton: {
    padding: 8,
  },
  backButtonText: {
    fontSize: 24,
    color: '#2196F3',
  },
  headerPlaceholder: {
    width: 40,
  },
  scrollView: {
    flex: 1,
  },
  profileSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    margin: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  profileInitials: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  initialsText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 4,
  },
  profilePosition: {
    fontSize: 16,
    color: '#757575',
    marginBottom: 8,
  },
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8E1',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#FFA000',
    marginTop: 4,
  },
  adminBadgeText: {
    color: '#FF8F00',
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 4,
    letterSpacing: 0.5,
  },
  infoSection: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  infoLabel: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 16,
    color: '#212121',
    marginBottom: 4,
  },
  sobrietyTime: {
    fontSize: 14,
    color: '#2196F3',
    fontWeight: '500',
  },
  actionsSection: {
    marginTop: 8,
  },
  actionsSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 16,
  },
  actionButton: {
    color: '#D32F2F',
    marginBottom: 12,
  },
  phoneActionsContainer: {
    flexDirection: 'row',
    marginTop: 8,
  },
  phoneActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    marginRight: 12,
  },
  phoneActionText: {
    fontSize: 14,
    fontWeight: '500',
    marginLeft: 4,
  },
  callText: {
    color: '#4CAF50',
  },
  smsText: {
    color: '#2196F3',
  },
  removeButton: {
    marginBottom: 12,
    borderColor: '#D32F2F',
  },
  removeButtonText: {
    color: '#D32F2F',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  servicePositionsList: {
    gap: 8,
  },
  servicePositionsIconContainer: {
    marginLeft: 4,
    paddingBottom: 6,
  },
  servicePositionItem: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
  },
  servicePositionHeader: {
    marginBottom: 4,
  },
  servicePositionName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 2,
  },
  servicePositionDescription: {
    fontSize: 14,
    color: '#757575',
    marginTop: 2,
  },
  servicePositionTerm: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  servicePositionTermText: {
    fontSize: 12,
    color: '#757575',
    marginLeft: 4,
  },
  sponsorshipStatus: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 8,
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
  },
  sponsorshipIcon: {
    marginRight: 8,
    marginTop: 2,
  },
  sponsorshipInfo: {
    flex: 1,
  },
  sponsorshipText: {
    fontSize: 16,
    color: '#212121',
    marginBottom: 4,
  },
  sponsorshipDetail: {
    fontSize: 14,
    color: '#757575',
    marginTop: 2,
  },
  reportSection: {
    marginTop: 8,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#EEEEEE',
  },
  reportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FF9800',
    backgroundColor: '#FFF8E1',
  },
  reportButtonText: {
    marginLeft: 8,
    fontSize: 16,
    fontWeight: '500',
    color: '#FF9800',
  },
});

import {StyleSheet} from 'react-native';

export const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#FFFFFF'},
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  flex: {flex: 1},
  listContent: {padding: 12, paddingBottom: 16},
  loadingEarlier: {padding: 12, alignItems: 'center'},
  muteButton: {marginRight: 16},
  emptyContainer: {
    flex: 1,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 60,
  },
  emptyText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#616161',
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 15,
    color: '#9E9E9E',
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: 16,
  },
});

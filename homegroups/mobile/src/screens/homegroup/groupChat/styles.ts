import {StyleSheet} from 'react-native';

/** Styles shared by the locked view, the loader and the empty list. */
export const shared = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 8,
    fontSize: 16,
    color: '#757575',
  },
  emptySubtext: {
    fontSize: 15,
    color: '#9E9E9E',
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: 16,
  },
});

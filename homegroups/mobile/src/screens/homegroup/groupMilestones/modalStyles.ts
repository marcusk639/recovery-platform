import {StyleSheet} from 'react-native';
import {DARK_GOLD, GOLD} from './styles';

/** The record-chip form and the anniversary-card dialog. */
export const modalStyles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
    width: '100%',
    maxWidth: 500,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 16,
  },
  modalMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    padding: 10,
    marginBottom: 14,
    gap: 8,
  },
  modalMemberName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1565C0',
  },
  modalLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#424242',
    marginBottom: 6,
  },
  modalLabelHint: {
    fontWeight: '400',
    color: '#9E9E9E',
    fontSize: 12,
  },
  thresholdScroll: {
    marginBottom: 14,
    flexGrow: 0,
  },
  thresholdChip: {
    borderWidth: 1.5,
    borderColor: GOLD,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginRight: 8,
  },
  thresholdChipSelected: {
    backgroundColor: GOLD,
  },
  thresholdChipText: {
    fontSize: 13,
    color: DARK_GOLD,
    fontWeight: '600',
  },
  thresholdChipTextSelected: {
    color: '#FFFFFF',
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#212121',
    marginBottom: 14,
  },
  notesInput: {
    height: 80,
    textAlignVertical: 'top',
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 4,
  },
  cancelButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  cancelButtonText: {
    fontSize: 14,
    color: '#757575',
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: GOLD,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  submitButtonDisabled: {
    backgroundColor: '#BDBDBD',
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  // Card preview
  cardPreview: {
    marginBottom: 16,
    alignItems: 'center',
  },
  cardPreviewInner: {
    backgroundColor: '#FFF8E7',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: GOLD,
    padding: 20,
    alignItems: 'center',
    width: '100%',
  },
  cardAccent: {
    width: 48,
    height: 3,
    backgroundColor: GOLD,
    borderRadius: 2,
    marginVertical: 6,
  },
  cardGroupName: {
    fontSize: 11,
    fontWeight: '600',
    color: DARK_GOLD,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  cardCelebrating: {
    fontSize: 10,
    color: DARK_GOLD,
    letterSpacing: 2,
    marginTop: 10,
    marginBottom: 2,
  },
  cardDays: {
    fontSize: 32,
    fontWeight: '800',
    color: DARK_GOLD,
  },
  cardSubtitle: {
    fontSize: 12,
    color: DARK_GOLD,
    letterSpacing: 1,
    marginBottom: 10,
  },
  cardMemberName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#3D2B1F',
  },
  anonymousToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  anonymousText: {
    fontSize: 14,
    color: '#424242',
  },
  shareIcon: {
    marginRight: 6,
  },
});

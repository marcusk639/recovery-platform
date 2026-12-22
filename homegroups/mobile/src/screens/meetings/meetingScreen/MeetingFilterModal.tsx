import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useModalInsets} from '../../../hooks/useModalInsets';
import {
  DAY_OPTIONS,
  MEETING_TYPE_OPTIONS,
  TIME_OF_DAY_OPTIONS,
  optionValue,
} from './meetingScreenRules';
import type {TypeFilter} from './meetingScreenRules';
import {modalStyles} from './modalStyles';
import type {MeetingFilterControls} from './useMeetingFilters';
import {FilterChipRow, FormatToggle} from './FilterChips';

type Props = {
  visible: boolean;
  filters: MeetingFilterControls;
  onClose: () => void;
  onApply: () => void;
};

function FilterSections({filters}: {filters: MeetingFilterControls}) {
  const {showOnline, showInPerson, typeFilter, day, timeOfDay} = filters.values;
  const bothOff = !showOnline && !showInPerson;
  return (
    <ScrollView>
      <Text style={styles.filterSectionTitle}>Format</Text>
      <View style={styles.typeFilterContainer}>
        <FormatToggle
          label="In-Person"
          active={showInPerson}
          warn={bothOff}
          onPress={filters.toggleInPerson}
          testID="filter-inperson-button"
        />
        <FormatToggle
          label="Online"
          active={showOnline}
          warn={bothOff}
          onPress={filters.toggleOnline}
          testID="filter-online-button"
        />
      </View>

      <Text style={styles.filterSectionTitle}>Program Type</Text>
      <FilterChipRow
        options={MEETING_TYPE_OPTIONS}
        isActive={type => typeFilter === type}
        onPress={type => filters.pressType(type as TypeFilter)}
        testID={type => `filter-type-${type}-chip`}
      />

      <Text style={styles.filterSectionTitle}>Day of Week</Text>
      <FilterChipRow
        options={DAY_OPTIONS}
        isActive={label => day === optionValue(label)}
        onPress={filters.pressDay}
        testID={label => `filter-day-${label}-chip`}
      />

      <Text style={styles.filterSectionTitle}>Time of Day</Text>
      <FilterChipRow
        options={TIME_OF_DAY_OPTIONS}
        isActive={label => timeOfDay === optionValue(label)}
        onPress={filters.pressTimeOfDay}
        testID={label => `filter-time-${label}-chip`}
      />
    </ScrollView>
  );
}

/** Format, type, day and time filters. Apply also re-runs the search. */
export function MeetingFilterModal({
  visible,
  filters,
  onClose,
  onApply,
}: Props) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
      testID="meetings-filter-modal">
      <Pressable style={modalStyles.modalOverlay}>
        <View
          style={[
            styles.filterModalContainer,
            modalInsets.bottom > 0 && {
              paddingBottom: 20 + modalInsets.bottom,
            },
          ]}>
          <View style={styles.pullIndicator} />
          <View style={modalStyles.locationModalHeader}>
            <Text style={modalStyles.locationModalTitle}>Filters</Text>
            <TouchableOpacity
              onPress={onClose}
              style={modalStyles.closeButton}
              testID="meetings-filter-close-button">
              <Icon name="close" size={24} color="#757575" />
            </TouchableOpacity>
          </View>

          <FilterSections filters={filters} />

          <TouchableOpacity
            style={styles.applyFilterButton}
            onPress={onApply}
            testID="meetings-filter-apply-button">
            <Text style={styles.applyFilterButtonText}>Apply Filters</Text>
          </TouchableOpacity>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  filterModalContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
    maxHeight: '80%',
    width: '100%',
  },
  pullIndicator: {
    width: 40,
    height: 5,
    backgroundColor: '#E0E0E0',
    borderRadius: 2.5,
    marginBottom: 16,
  },
  filterSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#424242',
    marginBottom: 12,
    marginTop: 8,
  },
  typeFilterContainer: {
    flexDirection: 'row',
    marginBottom: 16,
    gap: 12,
  },
  applyFilterButton: {
    marginTop: 16,
    backgroundColor: '#2196F3',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  applyFilterButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});

import React from 'react';
import {FlatList, StyleSheet, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {FilterOption, FilterSheet, optionIconColor} from './FilterSheet';
import {
  RADIUS_OPTIONS,
  TYPE_FILTERS,
  typeIconName,
  type TypeFilter,
} from './searchRules';

type TypeProps = {
  visible: boolean;
  selected: TypeFilter;
  onSelect: (type: TypeFilter) => void;
  onClose: () => void;
};

export function TypeFilterModal({
  visible,
  selected,
  onSelect,
  onClose,
}: TypeProps) {
  return (
    <FilterSheet visible={visible} title="Group Type" onClose={onClose}>
      <FlatList
        data={TYPE_FILTERS}
        keyExtractor={item => item}
        renderItem={({item: type}) => {
          const iconName = typeIconName(type);
          return (
            <FilterOption
              label={type}
              selected={selected === type}
              onPress={() => onSelect(type)}
              icon={
                <View style={styles.typeIconContainer}>
                  {iconName && (
                    <Icon
                      name={iconName}
                      size={24}
                      color={optionIconColor(selected === type)}
                    />
                  )}
                </View>
              }
            />
          );
        }}
      />
    </FilterSheet>
  );
}

type RadiusProps = {
  visible: boolean;
  selected: number;
  onSelect: (radius: number) => void;
  onClose: () => void;
};

export function RadiusFilterModal({
  visible,
  selected,
  onSelect,
  onClose,
}: RadiusProps) {
  return (
    <FilterSheet visible={visible} title="Search Radius" onClose={onClose}>
      <FlatList
        data={RADIUS_OPTIONS}
        keyExtractor={item => item.toString()}
        renderItem={({item: radius}) => (
          <FilterOption
            label={`${radius} miles`}
            selected={selected === radius}
            onPress={() => onSelect(radius)}
            icon={
              <Icon
                name="map-marker-radius"
                size={24}
                color={optionIconColor(selected === radius)}
              />
            }
          />
        )}
      />
    </FilterSheet>
  );
}

const styles = StyleSheet.create({
  typeIconContainer: {
    marginRight: 12,
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

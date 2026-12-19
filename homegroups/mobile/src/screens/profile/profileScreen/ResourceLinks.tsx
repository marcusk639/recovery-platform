import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {FEATURE_FLAGS} from '../../../config/featureFlags';
import type {GoTo, ProfileRoute} from './types';
import {styles as shared} from './styles';

type Row = {
  route: ProfileRoute;
  testID: string;
  icon: string;
  iconColor: string;
  title: string;
  subtitle: string;
  chevron: string;
};

// "book-heart-outline" and "chevron-right" are not Ionicons glyph names, so
// the journal row has shipped with missing icons. Kept as is.
const GRATITUDE: Row = {
  route: 'GratitudeJournal',
  testID: 'profile-gratitude-journal-button',
  icon: 'book-heart-outline',
  iconColor: '#2196F3',
  title: 'Gratitude Journal',
  subtitle: 'Record daily gratitudes',
  chevron: 'chevron-right',
};

// Each flag-gated row with its flag, read at render time.
const GATED: [() => boolean, Row][] = [
  // Today's Reflection — V4.2.1 (no content; copyright issues)
  [
    () => FEATURE_FLAGS.SHOW_V4_CONTENT_DAILY_REFLECTION,
    {
      route: 'DailyReflection',
      testID: 'profile-daily-reflection-button',
      icon: 'sunny-outline',
      iconColor: '#F9A825',
      title: "Today's Reflection",
      subtitle: 'Daily reflection & group thought',
      chevron: 'chevron-forward',
    },
  ],
  // Literature & Resources — V4.2.2 (copyright-fraught; no content)
  [
    () => FEATURE_FLAGS.SHOW_V4_CONTENT_LITERATURE,
    {
      route: 'LiteratureIndex',
      testID: 'profile-literature-button',
      icon: 'library-outline',
      iconColor: '#7B1FA2',
      title: 'Literature & Resources',
      subtitle: 'Guides, meditations, step study',
      chevron: 'chevron-forward',
    },
  ],
  // Sobriety Calculator — V4.2.4 (standalone apps do this better)
  [
    () => FEATURE_FLAGS.SHOW_V4_CONTENT_SOBRIETY_CALCULATOR,
    {
      route: 'SobrietyCalculator',
      testID: 'profile-sobriety-calculator-button',
      icon: 'calculator-outline',
      iconColor: '#4CAF50',
      title: 'Sobriety Calculator',
      subtitle: 'Days sober, milestones & chip countdown',
      chevron: 'chevron-forward',
    },
  ],
];

function ResourceRow({row, goTo}: {row: Row; goTo: GoTo}) {
  return (
    <TouchableOpacity
      style={shared.section}
      onPress={() => goTo(row.route)}
      testID={row.testID}>
      <View style={styles.row}>
        <Icon
          name={row.icon}
          size={24}
          color={row.iconColor}
          style={styles.icon}
        />
        <View style={styles.fill}>
          <Text style={shared.sectionTitle}>{row.title}</Text>
          <Text style={styles.subtitle}>{row.subtitle}</Text>
        </View>
        <Icon name={row.chevron} size={20} color="#9E9E9E" />
      </View>
    </TouchableOpacity>
  );
}

/** The gratitude journal row, then the content rows whose flags are on. */
export function ResourceLinks({goTo}: {goTo: GoTo}) {
  return (
    <>
      <ResourceRow row={GRATITUDE} goTo={goTo} />
      {GATED.filter(([enabled]) => enabled()).map(([, row]) => (
        <ResourceRow key={row.testID} row={row} goTo={goTo} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  fill: {flex: 1},
  icon: {marginRight: 12},
  subtitle: {fontSize: 13, color: '#757575'},
});

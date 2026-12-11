import React from 'react';
import {Text, View} from 'react-native';
import {LinkRow} from './fieldRows';
import {openLegalUrl} from './legalLinks';
import {
  PRIVACY_POLICY_URL,
  TERMS_OF_SERVICE_URL,
} from './profileManagementRules';
import {styles} from './styles';

/** Data & Privacy: export the user's data, or start account deletion. */
export function DataPrivacySection({
  exportingData,
  onExport,
  onDelete,
}: {
  exportingData: boolean;
  onExport: () => void;
  onDelete: () => void;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Data & Privacy</Text>
      <LinkRow
        label={exportingData ? 'Exporting...' : 'Download My Data'}
        disabled={exportingData}
        onPress={onExport}
      />
      <LinkRow label="Delete My Account" onPress={onDelete} danger />
    </View>
  );
}

/** Privacy Policy and Terms of Service links, then the app version. */
export function LegalSection() {
  return (
    <>
      <View style={styles.section}>
        <LinkRow
          label="Privacy Policy"
          onPress={() => openLegalUrl(PRIVACY_POLICY_URL, 'Privacy Policy')}
        />
        <LinkRow
          label="Terms of Service"
          onPress={() => openLegalUrl(TERMS_OF_SERVICE_URL, 'Terms of Service')}
        />
      </View>
      <View style={styles.versionContainer}>
        <Text style={styles.versionText}>Homegroups v1.0.0</Text>
      </View>
    </>
  );
}

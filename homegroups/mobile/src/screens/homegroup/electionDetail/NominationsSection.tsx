import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ElectionNominee} from '../../../types/schema';
import {styles} from './styles';

type Props = {
  nonWithdrawnNominees: ElectionNominee[];
  iAmNominated: boolean;
  isAdmin: boolean;
  submitting: boolean;
  nomineeStatement: string;
  setNomineeStatement: (text: string) => void;
  handleNominateSelf: () => Promise<void>;
  handleTransitionToVoting: () => Promise<void>;
};

/** Nominations open: the nominee list, self-nomination and the admin action. */
const NominationsSection: React.FC<Props> = ({
  nonWithdrawnNominees,
  iAmNominated,
  isAdmin,
  submitting,
  nomineeStatement,
  setNomineeStatement,
  handleNominateSelf,
  handleTransitionToVoting,
}) => (
  <>
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        Nominees ({nonWithdrawnNominees.length})
      </Text>
      {nonWithdrawnNominees.length === 0 ? (
        <Text style={styles.emptyText}>No nominees yet.</Text>
      ) : (
        nonWithdrawnNominees.map(nominee => (
          <View key={nominee.userId} style={styles.nomineeRow}>
            <View style={styles.nomineeIcon}>
              <Icon name="account-circle" size={32} color="#757575" />
            </View>
            <View style={styles.nomineeInfo}>
              <Text style={styles.nomineeName}>{nominee.displayName}</Text>
              {nominee.nominatedBy !== nominee.userId && (
                <Text style={styles.nomineeBy}>Nominated by someone</Text>
              )}
              {nominee.nomineeStatement ? (
                <Text style={styles.nomineeStatement}>
                  "{nominee.nomineeStatement}"
                </Text>
              ) : null}
            </View>
          </View>
        ))
      )}

      {!iAmNominated && (
        <>
          <TextInput
            style={styles.statementInput}
            placeholder="Optional: statement of candidacy..."
            placeholderTextColor="#9E9E9E"
            value={nomineeStatement}
            onChangeText={setNomineeStatement}
            multiline
          />
          <TouchableOpacity
            style={styles.nominateButton}
            onPress={handleNominateSelf}
            disabled={submitting}
            testID="nominate-self-button">
            {submitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.nominateButtonText}>Nominate Myself</Text>
            )}
          </TouchableOpacity>
        </>
      )}
    </View>

    {isAdmin && (
      <View style={styles.adminSection}>
        <Text style={styles.adminSectionTitle}>Admin Actions</Text>
        <TouchableOpacity
          style={styles.adminButton}
          onPress={handleTransitionToVoting}
          disabled={submitting}>
          <Text style={styles.adminButtonText}>
            Close Nominations &amp; Open Voting
          </Text>
        </TouchableOpacity>
      </View>
    )}
  </>
);

export default NominationsSection;

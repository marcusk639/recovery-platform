import React from 'react';
import {View, Text, TouchableOpacity, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

type Props = {
  exporting: boolean;
  onExport: () => void;
  onYearEndReport: () => void;
};

/** The CSV export button and the Year-End report link. */
const ExportCard: React.FC<Props> = ({
  exporting,
  onExport,
  onYearEndReport,
}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="export-variant" size={20} color="#F57C00" />
      <Text style={styles.cardTitle}>Export</Text>
    </View>
    <TouchableOpacity
      style={styles.exportBtn}
      onPress={onExport}
      disabled={exporting}
      testID="treasury-export-csv-btn">
      {exporting ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <>
          <Icon
            name="file-delimited"
            size={18}
            color="#FFFFFF"
            style={styles.exportIcon}
          />
          <Text style={styles.exportBtnText}>Export as CSV</Text>
        </>
      )}
    </TouchableOpacity>
    <Text style={styles.exportSubtext}>
      Exports all transactions in the selected period range
    </Text>

    <TouchableOpacity
      style={styles.yearEndLink}
      onPress={onYearEndReport}
      testID="year-end-report-link">
      <Icon
        name="file-pdf-box"
        size={18}
        color="#F57C00"
        style={styles.yearEndIcon}
      />
      <Text style={styles.yearEndLinkText}>Full Year-End Report →</Text>
    </TouchableOpacity>
  </View>
);

export default ExportCard;

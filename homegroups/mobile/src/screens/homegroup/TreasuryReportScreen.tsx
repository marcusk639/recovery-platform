import React from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {format} from 'date-fns';

import {useTreasuryReport} from './treasuryReport/useTreasuryReport';
import {useReportActions} from './treasuryReport/useReportActions';
import {renderCategoryBreakdown} from './treasuryReport/CategoryBreakdown';
import {MonthHeader} from './treasuryReport/MonthHeader';
import {ReportActions} from './treasuryReport/ReportActions';
import {ReportSummary} from './treasuryReport/ReportSummary';
import {SavedReportBanner} from './treasuryReport/SavedReportBanner';
import {TransactionsSection} from './treasuryReport/TransactionsSection';
import {styles} from './treasuryReport/styles';

const TreasuryReportScreen: React.FC = () => {
  const {
    groupName,
    currentUser,
    canAccessTreasury,
    selectedDate,
    isGenerating,
    report,
    viewingSavedReport,
    generateReport,
    goToPreviousMonth,
    goToNextMonth,
    handleGenerateFresh,
  } = useTreasuryReport();
  const {
    isSaving,
    isSharing,
    handleSaveReport,
    handleShareText,
    handleSharePDF,
  } = useReportActions(report, groupName, currentUser);

  if (!canAccessTreasury) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <View style={styles.errorContainer}>
          <Icon name="lock" size={48} color="#9E9E9E" />
          <Text style={styles.errorTitle}>Access Denied</Text>
          <Text style={styles.errorText}>
            Only treasurers and admins can generate treasury reports.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
      {/* Header with Month Selector and Saved Reports Button */}
      <MonthHeader
        selectedDate={selectedDate}
        onPrevious={goToPreviousMonth}
        onNext={goToNextMonth}
      />

      {/* Viewing Saved Report Indicator */}
      {viewingSavedReport && (
        <SavedReportBanner
          createdAt={viewingSavedReport.createdAt}
          onRegenerate={handleGenerateFresh}
        />
      )}

      {/* Generate Button */}
      {!report && !isGenerating && (
        <View style={styles.generateContainer}>
          <TouchableOpacity
            style={styles.generateButton}
            onPress={generateReport}>
            <Icon name="file-chart" size={24} color="#FFFFFF" />
            <Text style={styles.generateButtonText}>Generate Report</Text>
          </TouchableOpacity>
          <Text style={styles.generateHint}>
            Generate a treasury report for {format(selectedDate, 'MMMM yyyy')}
          </Text>
        </View>
      )}

      {/* Loading State */}
      {isGenerating && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1976D2" />
          <Text style={styles.loadingText}>Generating report...</Text>
        </View>
      )}

      {/* Report Content */}
      {report && !isGenerating && (
        <ScrollView style={styles.scrollView}>
          <ReportSummary report={report} />

          {/* Income Breakdown */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Income Breakdown</Text>
            {renderCategoryBreakdown(report.incomeByCategory, 'income')}
          </View>

          {/* Expense Breakdown */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Expense Breakdown</Text>
            {renderCategoryBreakdown(report.expensesByCategory, 'expense')}
          </View>

          <TransactionsSection transactions={report.transactions} />

          <ReportActions
            isSharing={isSharing}
            isSaving={isSaving}
            onSharePDF={handleSharePDF}
            onShareText={handleShareText}
            onSave={handleSaveReport}
          />

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Report generated: {format(new Date(), 'MMM d, yyyy h:mm a')}
            </Text>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default TreasuryReportScreen;

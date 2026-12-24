import React, {useState} from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {TAB_ROOT_EDGES} from '../../navigation/safeAreaEdges';
import {RouteProp} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {GroupStackParamList} from '../../types/navigation';
import {getAuth} from '@react-native-firebase/auth';
import ReportContentModal from '../../components/moderation/ReportContentModal';
import {useMemberDetailData} from './memberDetail/useMemberDetailData';
import {useMemberActions} from './memberDetail/useMemberActions';
import {callMember, textMember} from './memberDetail/contactLinks';
import {
  MemberProfileHeader,
  MemberSinceSection,
  PhoneSection,
  SobrietySection,
} from './memberDetail/MemberProfileSections';
import {
  ServicePositionsSection,
  SponsorshipSection,
} from './memberDetail/ServiceAndSponsorSections';
import {MemberActions} from './memberDetail/MemberActions';
import {styles} from './memberDetail/styles';

type MemberDetailScreenRouteProp = RouteProp<
  GroupStackParamList,
  'GroupMemberDetails'
>;

type MemberDetailScreenNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'GroupMemberDetails'
>;

type Props = {
  route: MemberDetailScreenRouteProp;
  navigation: MemberDetailScreenNavigationProp;
};

const MemberDetailScreen: React.FC<Props> = ({route, navigation}) => {
  const {groupId, memberId} = route.params;

  const {
    member,
    loading,
    servicePositions,
    sponsorSettings,
    isCurrentUserAdmin,
  } = useMemberDetailData(groupId, memberId);

  const [reportModalVisible, setReportModalVisible] = useState(false);

  const currentUser = getAuth().currentUser;
  const isViewingOwnProfile = memberId === currentUser?.uid;

  const actions = useMemberActions({
    groupId,
    memberId,
    member,
    currentUser,
    navigation,
  });

  if (loading || !member) {
    return (
      <SafeAreaView edges={TAB_ROOT_EDGES} style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Loading member details...</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={TAB_ROOT_EDGES}
      style={styles.container}
      testID="member-detail-screen">
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Member Details</Text>
        <View style={styles.headerPlaceholder} />
      </View>

      <ScrollView style={styles.scrollView}>
        <View style={styles.profileSection}>
          <MemberProfileHeader member={member} />
          <SobrietySection member={member} />
          <PhoneSection
            member={member}
            onCall={callMember}
            onText={textMember}
          />
          <MemberSinceSection member={member} />
          <ServicePositionsSection positions={servicePositions} />
          <SponsorshipSection sponsorSettings={sponsorSettings} />
          <MemberActions
            isViewingOwnProfile={isViewingOwnProfile}
            isCurrentUserAdmin={isCurrentUserAdmin}
            showAdminActions={
              isCurrentUserAdmin && memberId !== currentUser?.uid
            }
            memberIsAdmin={member.isAdmin}
            busy={actions.processingAction}
            onMessage={actions.handleStartDirectMessage}
            onReport={() => setReportModalVisible(true)}
            onMakeAdmin={actions.handleMakeAdmin}
            onRemoveAdmin={actions.handleRemoveAdmin}
            onRemoveMember={actions.handleRemoveMember}
          />
        </View>
      </ScrollView>

      {/* Report Modal */}
      <ReportContentModal
        visible={reportModalVisible}
        onClose={() => setReportModalVisible(false)}
        contentType="user"
        reportedUserId={memberId}
        reportedUserName={member.name}
        groupId={groupId}
      />
    </SafeAreaView>
  );
};

export default MemberDetailScreen;

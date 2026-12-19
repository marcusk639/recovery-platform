/**
 * HouseSummary - Migrated to Functional Component
 *
 * Phase 3.3: Migrated from withRats + withAdminResolver + withPopover HOCs to Context hooks
 * - Removed: withRats, withAdminResolver, withPopover HOCs
 * - Added: useNotification hook for popover functionality
 * - Data resolution now handled via Redux state only (resolver logic unnecessary)
 *
 * Previous changes:
 * - Class component -> Functional component
 * - Uses useAppSelector for Redux state
 * - Uses React Query hooks for additional data fetching where beneficial
 */

import React, { useMemo } from 'react';
import { View } from 'react-native';

// Hooks
import { useGuests } from '../../../state/queries';
import { useHouseApplications } from '../../../state/queries/applicationQueries';
import {
  useMayReviewApplications,
  useMyHouseTier,
} from '../../../state/queries/houseTierQueries';
import { useHouseWeekStats } from '../../../state/queries/activityQueries';
import { useCurrentWeek } from '../../../hooks/activity/useCurrentWeek';
import { useAppSelector } from '../../../state/store';
import { useSelectedHouse } from '../../../hooks/useSelectedHouse';
import { useLiveHouseDisputes } from '../../../hooks/useLiveHouseDisputes';
import { useNotification } from '../../../context';
import { useAutoAdvanceRotation } from '../../../hooks/useAutoAdvanceRotation';

// Components
import RatsScrollView from '../../../components/rats-scroll-view';
import { RatsText } from '../../../components/rats-text';
import RatsLoadingIndicator from '../../../components/rats-loading-indicator/rats-loading-indicator';
import ScreenHeader from '../../../components/screen-header';
import { RatsIcon, ClickableIcon } from '../../../components/rats-icon';
import WeekStatSummary from '../../../components/week-stat-summary';
import Section from '../../../components/rats-interactable-section';
import { Can } from '../../../components/auth';

// Types & Entities
import { House } from '../../../entities/House';
import { User } from '../../../entities/User';
import { Guests } from '../../../types';
import { Health } from '../../../constants/health';

// Utils
import { normalize, fontSize, color, ROW } from '../../../styles/theme';
import { HEALTH_ICON_MAP, HEALTH_STATUS_MAP } from '../../../util/guest';
import {
  getHousePercentage,
  isScoredResident,
  countOpenIssues,
  countOpenDisputes,
  countBeds,
} from '../../../util/house';
import { isDemo } from '../../../util/user';

// Navigation
import { Routes, RootStackParamList } from '../../../navigation/types';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

// Context
import { AuthConsumer, useRoleToken } from '../../../context/auth';
import { isAdmin } from '../../../util/roles';
import { useComplaints } from '../../../state/queries/complaintQueries';

// Styles
import styles from '../../Profile/ProfileStyles';

interface Props {
  navigation: NativeStackNavigationProp<RootStackParamList>;
}

/**
 * Render health description row
 */
const HealthDescription: React.FC<{ health: Health }> = ({ health }) => {
  return (
    <View style={{ ...ROW, alignItems: 'center' }}>
      <RatsIcon
        name={HEALTH_ICON_MAP[health]}
        solid
        size={normalize(15)}
        style={{ color: color.dark_grey, marginRight: normalize(20) }}
      />
      <RatsText
        text={HEALTH_STATUS_MAP[health]}
        style={{ fontSize: fontSize.regular, color: color.dark_grey }}
      />
    </View>
  );
};

/**
 * HouseSummary Component - House overview with health score and quick actions
 *
 * Uses Redux state and React Query hooks for data:
 * - Redux state provides house, user, and loading states
 * - React Query hooks provide cached guest data with automatic refetch
 * - useNotification hook provides popover functionality
 */
const HouseSummary: React.FC<Props> = ({ navigation }) => {
  // Context hooks
  const { showPopover } = useNotification();

  // Get data from Redux
  const { house } = useSelectedHouse();
  // Open disputes from the server-owned live list, not house.disputes.
  const { disputes: liveDisputes, error: disputesError } = useLiveHouseDisputes(house?.id);
  const user = useAppSelector((state: any) => state.user.user) as User | null;
  const requestingHouses = useAppSelector(
    (state: any) => state.houses.requestingHouses,
  ) as boolean;
  const requestingAdmin = useAppSelector(
    (state: any) => state.admin.requestingAdmin,
  ) as boolean;
  const token = useRoleToken();
  const isHouseStaff = !!house?.id && isAdmin(token, house.id);
  // OD-7: staff count every complaint; anyone else only their own.
  const { complaints: visibleComplaints } = useComplaints(
    house,
    isHouseStaff,
    user?.uid || user?.id || undefined,
  );
  // The gear (house:settings) is for owners and managers; the tier tells a
  // manager from a peer leader, who share the admin claim.
  const houseTier = useMyHouseTier(house?.id ?? '', isHouseStaff);

  // Auto-advance chore rotation if a new week has started. Only staff may
  // update it; a resident's attempt is refused by the rules.
  useAutoAdvanceRotation(house?.id ?? '', isHouseStaff);

  // React Query is the sole source of truth for guests; the Redux
  // state.guests.guests slot was a dead fallback (cacheGuests was never
  // dispatched). See .full-review/01-quality-architecture.md [A2].
  const { data: queryGuests } = useGuests(house?.id || '', !!house?.id);

  // Fetch pending application count for operator badge
  // Only owners and managers may read applications (owner decision
  // 2026-11-27): a resident's or a peer leader's query is refused (#197), so
  // neither makes it, and the Applications card is theirs only.
  const mayReviewApplications = useMayReviewApplications(
    isHouseStaff ? (house?.id ?? '') : '',
  );
  const { data: appList } = useHouseApplications(
    house?.id || '',
    isHouseStaff && mayReviewApplications,
  );
  const pendingCount = (appList ?? []).filter(
    (a: { status: string }) => a.status === 'pending',
  ).length;

  const selectedGuests: Guests = queryGuests || {};

  const { startDate: weekStart } = useCurrentWeek(house?.timezone);
  const scoredGuestIds = useMemo(
    () =>
      house
        ? Object.values((queryGuests ?? {}) as Guests)
            .filter(guest => isScoredResident(guest, house))
            .map(guest => guest.id)
        : [],
    [queryGuests, house],
  );
  const weekStats = useHouseWeekStats(scoredGuestIds, weekStart, !!house?.id);

  // Show popover for demo mode
  const showDemoPopover = () => {
    showPopover(
      'House Settings',
      'House details and operations can be modified in house settings.\n\nThis feature is disabled in demo mode.',
    );
  };

  // Loading state
  if (requestingHouses || requestingAdmin || !house) {
    return <RatsLoadingIndicator />;
  }

  // Calculate house stats
  const disputeNumber = countOpenDisputes({ ...house, disputes: liveDisputes });
  const issuesNumber = countOpenIssues(house);
  const beds = countBeds(house.rooms);

  return (
    <RatsScrollView
      testID="main-app-screen"
      contentContainerStyle={styles.container}>
      {/******************************* HEADER *******************************/}
      <ScreenHeader
        renderHouseButton
        clickableHouseButton={!!(user && user.isAdmin)}
        icon={
          <AuthConsumer>
            {({ token }) => (
              <Can
                role={token.role[house.id]}
                action="house:settings"
                data={{ houseTier }}
                yes={() => (
                  <ClickableIcon
                    containerProps={{
                      testID: 'house-settings-button',
                      onPress: () =>
                        user && isDemo(user.email)
                          ? showDemoPopover()
                          : navigation.navigate(Routes.HouseSettings),
                    }}
                    iconProps={{
                      size: normalize(25),
                      name: 'cog',
                      style: { color: color.baby_blue },
                    }}
                  />
                )}
                no={() => null}
              />
            )}
          </AuthConsumer>
        }
        header={house.name}
      />

      {/******************************* HEALTH SCORE ********************************/}
      {weekStats.isLoading ? (
        <View testID="health-score-loading">
          <RatsLoadingIndicator />
        </View>
      ) : weekStats.isError ? (
        <RatsText
          text="The health score couldn't load."
          style={{ fontSize: fontSize.regular, color: color.dark_grey }}
        />
      ) : (
        <WeekStatSummary
          percentage={getHousePercentage(house, selectedGuests, weekStats.stats)}
          header="HEALTH SCORE"
          rightSideContainer={{
            justifyContent: 'flex-start',
            alignItems: 'center',
          }}
          rightSideContent={
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <HealthDescription health="super happy" />
              <HealthDescription health="happy" />
              <HealthDescription health="neutral" />
              <HealthDescription health="sad" />
            </View>
          }
        />
      )}

      {/******************************* SECTIONS *********************************/}
      <Section
        name="Beds"
        description={`${beds.used} of ${beds.max} beds filled`}
        boxedIconName="bed"
        iconBackgroundColor={color.green_blue}
        onPress={() => navigation.navigate(Routes.Beds)}
      />
      <Section
        testID="house-disputes-button"
        name="Disputes"
        description={
          // An unreadable list is not "0 open disputes".
          disputesError
            ? "Couldn't load disputes"
            : `${disputeNumber} open ${disputeNumber === 1 ? 'dispute' : 'disputes'}`
        }
        boxedIconName="exclamation-triangle"
        iconBackgroundColor={color.red}
        onPress={() => navigation.navigate(Routes.HouseDisputes)}
        notifications={disputesError ? 0 : disputeNumber}
      />
      <Section
        name="Issues"
        description={`${issuesNumber} open ${
          issuesNumber === 1 ? 'issue' : 'issues'
        }`}
        boxedIconName="wrench"
        iconBackgroundColor={color.dark_blue}
        onPress={() => navigation.navigate(Routes.Issues)}
        notifications={issuesNumber}
      />
      <Section
        name="Complaints"
        description={`${visibleComplaints.length} ${
          visibleComplaints.length === 1 ? 'complaint' : 'complaints'
        }`}
        boxedIconName="thumbs-down"
        iconBackgroundColor={color.light_purple}
        onPress={() => navigation.navigate(Routes.Complaints)}
        notifications={visibleComplaints.length}
      />
      <Section
        name="Meetings"
        description="Meeting finder"
        boxedIconName="user-friends"
        iconBackgroundColor={color.cobalt}
        onPress={() => navigation.navigate(Routes.MeetingSearch)}
      />
      {/* Staff only (P5 Task 20); each screen also checks the role itself. */}
      {isHouseStaff && (
        <>
          <Section
            testID="drug-testing-section"
            name="Drug Testing"
            description="Log and review drug test results"
            boxedIconName="vial"
            iconBackgroundColor={color.dark_blue}
            onPress={() => navigation.navigate(Routes.DrugTesting)}
          />
          <Section
            testID="intake-section"
            name="Resident Intake"
            description="Onboard a new resident"
            boxedIconName="clipboard-list"
            iconBackgroundColor={color.green}
            onPress={() =>
              navigation.navigate(Routes.ResidentIntake, { houseId: house.id })
            }
          />
          {/* Owners and managers only (owner decision 2026-11-27, #321). */}
          {mayReviewApplications && (
            <Section
              testID="applications-section"
              name="Applications"
              description="Review resident applications"
              boxedIconName="file-alt"
              iconBackgroundColor={color.cobalt}
              notifications={pendingCount}
              onPress={() => navigation.navigate(Routes.ApplicationList)}
            />
          )}
        </>
      )}
      {house.houseType === 'oxford' && (
        <>
          <Section
            name="Oxford House Hub"
            description="Dashboard — officers, meetings, elections, EES"
            boxedIconName="home"
            iconBackgroundColor={color.main}
            onPress={() => navigation.navigate(Routes.OxfordDashboard)}
          />
          <Section
            name="Officers"
            description="Manage elected officers"
            boxedIconName="star"
            iconBackgroundColor={color.yellow}
            onPress={() => navigation.navigate(Routes.OfficerManagement)}
          />
          <Section
            name="Equal Expense Share"
            description="Track weekly expense share"
            boxedIconName="dollar-sign"
            iconBackgroundColor={color.green}
            onPress={() => navigation.navigate(Routes.EESTracker)}
          />
          <Section
            name="Business Meetings"
            description="Schedule and manage meetings"
            boxedIconName="calendar-alt"
            iconBackgroundColor={color.cobalt}
            onPress={() => navigation.navigate(Routes.BusinessMeetings)}
          />
          <Section
            name="Voting"
            description="Democratic voting (80% threshold)"
            boxedIconName="vote-yea"
            iconBackgroundColor={color.purple}
            onPress={() => navigation.navigate(Routes.OxfordVoting)}
          />
        </>
      )}
      <AuthConsumer>
        {({ token }) => (
          <Can
            role={token.role[house.id]}
            action="house:full-edit"
            yes={() => (
              <Section
                testID="manage-guests-button"
                name="Manage Guests"
                description="View and manage residents"
                boxedIconName="users"
                iconBackgroundColor={color.green_blue}
                onPress={() => navigation.navigate(Routes.GuestList)}
              />
            )}
            no={() => null}
          />
        )}
      </AuthConsumer>
    </RatsScrollView>
  );
};

export default HouseSummary;

//@ts-nocheck
// Phase 3.3: Migrated from withFormModal + withLoadingModal HOCs to useModal hook
// Removed: withFormModal, withLoadingModal HOCs
// Added: useModal hook for modal and loading state functionality
import React, { useCallback, useMemo, useEffect } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useModal } from '../../context';
import { houseKeys, useUpdateHouse } from '../../state/queries/houseQueries';
import ScreenHeader from '../../components/screen-header';
import Section from '../../components/rats-interactable-section';
import { House } from '../../entities/House';

import { color, CARD_STYLE, SAVE_BUTTON, normalize } from '../../styles/theme';
import { HouseSetup } from '../SetupWizards/HouseSetup';
import {
  updateHouseData as updateSetupHouse,
  startHouseSetup,
} from '../../state/slices/setupSlice';
import map from 'lodash/map';
import cloneDeep from 'lodash/cloneDeep';
import omit from 'lodash/omit';
import ChoreSetup from '../SetupWizards/ChoreSetup';
import ManagerSettings from './ManagerSettings';
import AdminManagement from './AdminManagement';
import { ContainerizedButton } from '../../components/containerized-button';
import RatsButton from '../../components/rats-button/rats-button';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhaseConfigSetup } from '../SetupWizards/PhaseSetup/PhaseConfigSetup';
import ManagerSetupProps from '../SetupWizards/ManagerSetupEntity';
import { Guests, Admins } from '../../types';
import GuestSetup from '../SetupWizards/GuestSetup';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppSelector, useAppDispatch } from '../../state/store';
import { useSelectedHouse } from '../../hooks/useSelectedHouse';
import { useGuests } from '../../state/queries/guestQueries';
import { useMayViewHouseMoney } from '../../state/queries/houseTierQueries';
import { useRoleToken } from '../../context/auth';
import { can } from '../../components/auth/can';
import { Routes, RootStackParamList } from '../../navigation/types';
import {
  peerLeadersMayDischarge,
  setPeerLeadersCanDischarge,
} from '../../services/peerLeaderDischarge';
import { logException } from '../../util/logging';

interface Props {
  navigation: NativeStackNavigationProp<RootStackParamList>;
}

/**
 * House Settings Screen
 *
 * Allows managers to configure house details, chores, phases, and manager permissions.
 *
 * @migrated Phase 2.2 - Converted from old Redux to RTK
 * @migrated Phase 3.3 - Replaced HOCs with useModal hook
 * Changes:
 * - Removed old Redux action imports (houseActions, setupActions)
 * - Added RTK imports from housesSlice and setupSlice
 * - Fixed import path: ../../state/hooks → ../../state/store
 * - Updated 7 selectors to use RTK state (removed 'as any' casts)
 * - Replaced 3 dispatch calls with RTK thunks (.unwrap() for error handling)
 * - Removed withFormModal and withLoadingModal HOCs
 * - Added useModal hook for modal state management
 */
const HouseSettings: React.FC<Props> = (props) => {
  // Context hooks
  const { showFormModal, dismissFormModal, setLoadingModalState } = useModal();

  const { navigation } = props;

  const dispatch = useAppDispatch();
  const { house, houseId } = useSelectedHouse();
  const mayViewHouseMoney = useMayViewHouseMoney(houseId ?? '');
  // Managers open this screen too (owner decision 2026-11-27, #308), but the
  // owner's entries stay behind house:full-edit: the house's details, its
  // staff, and Stripe Connect setup (the Connect callables refuse managers).
  const token = useRoleToken();
  const isOwner = !!houseId && can(token?.role?.[houseId], 'house:full-edit');
  const queryClient = useQueryClient();

  // Refetch on focus so returning from a sub-screen that mutated settings
  // shows fresh data instead of the RQ-cached pre-edit value.
  useFocusEffect(
    useCallback(() => {
      if (houseId) {
        queryClient.invalidateQueries({ queryKey: houseKeys.detail(houseId) });
      }
    }, [houseId, queryClient]),
  );

  const selectedHouse = useAppSelector((state) => state.setup?.selectedHouse || house);
  const selectedPhase = useAppSelector((state) => state.setup?.selectedPhase);
  // React Query is the source of truth for guests; see .full-review [A2].
  const { data: guests = {} } = useGuests(house?.id ?? '');
  const admins = useAppSelector((state) => state.admin.selectedAdmins);
  const updateHouseMutation = useUpdateHouse();
  // Hardened 2026-07-05: this previously read `updateHouseSettings` from
  // housesSlice, which does not export any such thunk — dispatching it threw
  // `TypeError: updateHouseSettings is not a function` on every House
  // Details/Chores/Phases/Guests/Managers save, masked by the file's
  // `@ts-nocheck`. useUpdateHouse is the real, already-wired React Query
  // mutation for houseService.updateHouse (the same Firestore write houses
  // already use elsewhere post-guests-migration).
  const updatingHouse = updateHouseMutation.isPending;
  const updatingHouseSuccessful = updateHouseMutation.isSuccess;
  const updatingHouseFailed = updateHouseMutation.isError;
  const error = updateHouseMutation.error;

  // OD-5: owners and managers decide whether peer leaders may discharge.
  const peerLeaderDischargeOn = peerLeadersMayDischarge(house);
  const togglePeerLeaderDischarge = useCallback(() => {
    if (!house?.id) return;
    const houseIdToSet = house.id;
    const next = !peerLeaderDischargeOn;
    Alert.alert(
      'Peer leaders can discharge',
      next
        ? 'Let peer leaders discharge residents in this house? They still cannot discharge themselves, other peer leaders or staff.'
        : 'Stop peer leaders discharging residents in this house? Owners and managers still can.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: next ? 'Turn on' : 'Turn off',
          onPress: async () => {
            try {
              await setPeerLeadersCanDischarge(houseIdToSet, next);
              queryClient.invalidateQueries({ queryKey: houseKeys.detail(houseIdToSet) });
            } catch (err) {
              logException(err, 'HouseSettings: peer leader discharge setting failed');
              Alert.alert('Not saved', "Couldn't change this setting. Try again.");
            }
          },
        },
      ],
    );
  }, [house?.id, peerLeaderDischargeOn, queryClient]);

  const initializeHouseSetup = useCallback(() => {
    dispatch(startHouseSetup({ house, guests, admins }));
  }, [house, guests, admins, dispatch]);

  const handleHouseSubmission = useCallback(
    async (values: House) => {
      dismissFormModal();
      dispatch(updateSetupHouse(values));
      // Rent is the Rent screen's alone (it previews charges first). These whole-house
      // saves start from a cached copy, which would write an older schedule back.
      await updateHouseMutation.mutateAsync({
        houseId: values.id,
        values: omit(values, ['rentFrequency', 'weeklyRent', 'monthlyRent']),
      });
      initializeHouseSetup();
    },
    [dismissFormModal, dispatch, updateHouseMutation, initializeHouseSetup],
  );

  const handlePhaseSubmit = useCallback(async () => {
    dismissFormModal();
    await updateHouseMutation.mutateAsync({
      houseId: selectedHouse.id,
      values: { phases: selectedHouse.phases },
    });
    initializeHouseSetup();
  }, [dismissFormModal, selectedHouse, updateHouseMutation, initializeHouseSetup]);

  const handleGuestSubmission = useCallback(
    async (values: House) => {
      const houseClone = cloneDeep(selectedHouse);
      const guestEmails = values.guestEmails.slice();
      if (guestEmails && guestEmails.length) {
        houseClone.pendingGuestInvites = houseClone.pendingGuestInvites
          ? [...houseClone.pendingGuestInvites, ...guestEmails]
          : guestEmails;
        houseClone.pendingGuestInvites = Array.from(new Set(houseClone.pendingGuestInvites));
      }
      return handleHouseSubmission({ ...houseClone });
    },
    [selectedHouse, handleHouseSubmission],
  );

  const cancel = useCallback(() => {
    initializeHouseSetup();
    dismissFormModal();
  }, [initializeHouseSetup, dismissFormModal]);

  const setupProps = useCallback(() => {
    return {
      selectedHouse: house,
      handleSubmit: handleHouseSubmission,
      onSubmit: handleGuestSubmission,
      forSettings: true,
      onPrevPress: cancel,
      handlePhaseSubmit: handlePhaseSubmit,
      handleChoreSubmit: handleHouseSubmission,
      initializeHouseSetup: initializeHouseSetup,
    };
  }, [
    house,
    handleHouseSubmission,
    handleGuestSubmission,
    cancel,
    handlePhaseSubmit,
    initializeHouseSetup,
  ]);

  const startChoreSetup = useCallback(() => {
    showFormModal(<ChoreSetup {...setupProps()} />, null, true);
  }, [showFormModal, setupProps]);

  const startPhaseSetup = useCallback(() => {
    showFormModal(<PhaseConfigSetup {...setupProps()} />, null, true);
  }, [showFormModal, setupProps]);

  const startHouseSetupModal = useCallback(() => {
    showFormModal(<HouseSetup {...setupProps()} />, null, true);
  }, [showFormModal, setupProps]);

  const rentOn = house?.rentFrequency === 'weekly' || house?.rentFrequency === 'monthly';

  const SETTINGS = useMemo(
    () => ({
      ...(isOwner
        ? {
            details: {
              action: startHouseSetupModal,
              label: 'Details',
              description: 'Update basic info about your house',
              iconName: 'cog',
              color: color.medium_grey,
            },
          }
        : {}),
      chores: {
        action: startChoreSetup,
        label: 'Chores',
        description: 'Add, update, or remove chores',
        iconName: 'dolly',
        color: color.medium_grey,
      },
      // The house's staff: the owner's (house:full-edit). The rules refuse a
      // manager's write of adminIds / superAdminIds anyway.
      ...(isOwner
        ? {
            manager: {
              action: () => showFormModal(<ManagerSettings {...setupProps()} />, null, true),
              label: 'Managers',
              description: 'Add or remove managers',
              iconName: 'gavel',
              color: color.medium_grey,
            },
            adminManagement: {
              action: () => showFormModal(<AdminManagement navigation={navigation} />, null, true),
              label: 'Admin Management',
              description: 'View, invite, and remove admins',
              iconName: 'user-shield',
              color: color.medium_grey,
            },
          }
        : {}),
      phases: {
        action: startPhaseSetup,
        label: 'Phases',
        description: 'Add, update, or remove phases',
        iconName: 'wrench',
        color: color.medium_grey,
      },
      guests: {
        action: () => showFormModal(<GuestSetup {...setupProps()} />, null, true),
        label: 'Guests',
        description: 'Invite new guests',
        iconName: 'user',
        color: color.medium_grey,
      },
      // Rent spec §4.1: with charging off, the entry prompts the manager to set it up.
      rent: {
        action: () => navigation.navigate(Routes.RentSettings),
        label: 'Rent',
        description: rentOn
          ? 'Rent schedule and price'
          : 'Not set up: residents are not charged rent',
        iconName: 'money-bill',
        color: color.medium_grey,
      },
      // The owner only: the Stripe Connect callables accept only owners.
      ...(isOwner
        ? {
            payments: {
              action: () => navigation.navigate(Routes.StripeSettings),
              label: 'Payments',
              description: 'Connect Stripe to accept rent payments',
              iconName: 'credit-card',
              color: color.medium_grey,
            },
          }
        : {}),
      // Owners and managers only: peer leaders see no house money, and the
      // rules refuse their reads of the house's payment records. Each of these
      // screens also refuses a peer leader itself (guardedScreens.ts).
      ...(mayViewHouseMoney
        ? {
            // Owner decision 2026-11-27: bulk-adding residents is for owners
            // and managers too; the screen checks the same itself.
            guestImport: {
              action: () => navigation.navigate(Routes.GuestImport),
              label: 'Import residents from CSV',
              description: 'Add current residents from a spreadsheet',
              iconName: 'file-import',
              color: color.medium_grey,
            },
            paymentDashboard: {
              action: () => navigation.navigate(Routes.PaymentDashboard),
              label: 'Payment Dashboard',
              description: 'View all resident payment activity',
              iconName: 'chart-bar',
              color: color.medium_grey,
            },
            balances: {
              action: () => navigation.navigate(Routes.BalanceDashboard),
              label: 'Balances',
              description: 'What each resident owes now',
              iconName: 'balance-scale',
              color: color.medium_grey,
            },
            // OD-5: whether peer leaders may discharge residents.
            peerLeaderDischarge: {
              action: togglePeerLeaderDischarge,
              label: 'Peer leaders can discharge',
              description: peerLeaderDischargeOn
                ? 'On: peer leaders may discharge residents'
                : 'Off: only owners and managers discharge residents',
              iconName: 'user-times',
              color: color.medium_grey,
            },
            // Peer leaders get no Reports (portal spec §5, owner 2026-11-09);
            // AdminReport is registered at manager rank.
            reports: {
              action: () => navigation.navigate(Routes.AdminReport),
              label: 'Reports',
              description:
                'View occupancy, compliance trends, and discharge summary',
              iconName: 'chart-line',
              color: color.medium_grey,
            },
          }
        : {}),
      shiftLog: {
        action: () =>
          navigation.navigate(Routes.StaffNotes, {
            houseId: house!.id,
            type: 'shift_log',
          }),
        label: 'Shift Log',
        description: 'Private notes between staff shifts',
        iconName: 'clipboard-list',
        color: color.medium_grey,
      },
    }),
    [
      startHouseSetupModal,
      startChoreSetup,
      startPhaseSetup,
      showFormModal,
      setupProps,
      navigation,
      mayViewHouseMoney,
      isOwner,
      rentOn,
      togglePeerLeaderDischarge,
      peerLeaderDischargeOn,
    ],
  );

  useEffect(() => {
    initializeHouseSetup();
  }, []);

  useEffect(() => {
    setLoadingModalState(
      updatingHouse,
      updatingHouseSuccessful,
      'Processing...',
      error ? 'Something went wrong' : null,
    );
  }, [updatingHouse, updatingHouseSuccessful, updatingHouseFailed, error, setLoadingModalState]);

  useEffect(() => {
    if (house) {
      initializeHouseSetup();
    }
  }, [house?.id]);

  return (
    <View style={{ flex: 1, backgroundColor: color.light_grey }} testID="house-settings-screen">
      <ScreenHeader header="House Settings" />
      {/* The entries outgrow a phone screen; only the list scrolls, so Done stays reachable. */}
      <ScrollView style={{ flex: 1 }} testID="house-settings-list">
        {map(SETTINGS, (setting, key) => {
          return (
            <Section
              key={setting.label}
              boxedIconColor={color.dark_grey}
              boxedIconName={setting.iconName}
              name={setting.label}
              description={setting.description}
              iconBackgroundColor={setting.color}
              onPress={setting.action}
              testID={
                key === 'manager'
                  ? 'managers-section'
                  : key === 'guests'
                    ? 'manage-guests-button'
                    : key === 'rent'
                      ? 'rent-settings-section'
                      : key === 'guestImport'
                        ? 'guest-import-section'
                        : key === 'balances'
                          ? 'balances-section'
                          : // Every other row gets a stable id too, so e2e can
                            // assert a row is absent by id: iOS merges a row's
                            // texts into one label, so a text match can't (XL-25).
                            `house-settings-${key}-row`
              }
            />
          );
        })}
      </ScrollView>
      <SafeAreaView
        edges={['bottom']}
        testID="house-settings-done-footer"
        style={[CARD_STYLE, { paddingVertical: normalize(30) }]}
      >
        <RatsButton onPress={navigation.goBack} title="Done" containerStyle={SAVE_BUTTON} />
      </SafeAreaView>
    </View>
  );
};

export default HouseSettings;

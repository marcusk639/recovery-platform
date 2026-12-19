/**
 * HouseSettings Screen Tests
 *
 * Covers:
 * - Renders without crash
 * - All 8 settings entries are visible
 * - Navigation press handlers (Payments, Payment Dashboard, Done/goBack)
 * - Modal is opened for each settings action (Details, Chores, Managers, etc.)
 * - useEffect triggers initializeHouseSetup
 * - Loading state is communicated to the modal context
 */

// ─── useSelectedHouse mock ────────────────────────────────────────────────────
const mockUseSelectedHouse = jest.fn();

jest.mock('../../../hooks/useSelectedHouse', () => ({
  useSelectedHouse: () => mockUseSelectedHouse(),
}));

// ─── houseQueries mock (useUpdateHouse) ───────────────────────────────────────
// Regression coverage for 2026-07-05: HouseSettings previously read house
// update loading/success/error state from a `updateHouseSettings` Redux thunk
// that didn't exist (masked by @ts-nocheck). It's now driven by the real
// useUpdateHouse React Query mutation, so loading/error tests control this
// mock directly instead of Redux `state.houses`.
const mockUseUpdateHouse = jest.fn();
const defaultUpdateHouseMutation = {
  isPending: false,
  isSuccess: false,
  isError: false,
  error: null,
  mutateAsync: jest.fn(() => Promise.resolve()),
};

jest.mock('../../../state/queries/houseQueries', () => ({
  houseKeys: {
    detail: (id: string) => ['houses', 'detail', id],
    lists: () => ['houses', 'list'],
  },
  useUpdateHouse: () => mockUseUpdateHouse(),
}));

// Owners and managers see the house's money; peer leaders do not (the rules
// refuse their reads of the house's payment records).
let mockMayViewHouseMoney = true;
// The house's owner by default; Payments (Stripe Connect setup) is theirs only.
let mockRole: Record<string, string> = { 'house-1': 'superAdmin' };
jest.mock('../../../context/auth', () => ({
  useRoleToken: () => ({ claims: {}, role: mockRole }),
}));
jest.mock('../../../state/queries/houseTierQueries', () => ({
  useMayViewHouseMoney: () => mockMayViewHouseMoney,
}));

// ─── Firebase mock ────────────────────────────────────────────────────────────
jest.mock('../../../../firebase-setup', () => ({
  firestore: {
    collection: jest.fn(() => ({
      doc: jest.fn(() => ({
        get: jest.fn(() => Promise.resolve({ exists: false, data: () => null })),
        set: jest.fn(() => Promise.resolve()),
        update: jest.fn(() => Promise.resolve()),
        delete: jest.fn(() => Promise.resolve()),
      })),
      get: jest.fn(() => Promise.resolve({ docs: [] })),
      where: jest.fn().mockReturnThis(),
    })),
    batch: jest.fn(() => ({
      set: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(() => Promise.resolve()),
    })),
  },
  functions: {
    httpsCallable: jest.fn(() => jest.fn(() => Promise.resolve({ data: {} }))),
  },
}));

// house.tsx builds its refs with the modular functions at load; the
// namespaced adapter maps them onto the firebase-setup mock.
jest.mock('@react-native-firebase/firestore', () => ({
  ...require('../../../../__mocks__/firebase-modular/namespaced-adapter'),
  firebase: {},
  FirebaseFirestoreTypes: {},
}));
jest.mock('@react-navigation/native-stack', () => ({}));

// Stub useFocusEffect so the screen can run outside a NavigationContainer.
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
}));

// ─── Service mocks ────────────────────────────────────────────────────────────
jest.mock('../../../services/house', () => ({
  getHouse: jest.fn(),
  houseCollection: {},
}));
jest.mock('../../../services/admin', () => ({
  getAdmins: jest.fn(() => Promise.resolve({})),
  adminCollection: {},
}));
jest.mock('../../../services/guest', () => ({
  getGuests: jest.fn(() => Promise.resolve({})),
  houseCollection: {},
}));

// ─── Context mocks ────────────────────────────────────────────────────────────
const mockShowFormModal = jest.fn();
const mockDismissFormModal = jest.fn();
const mockSetLoadingModalState = jest.fn();

jest.mock('../../../context', () => ({
  useNotification: () => ({
    showPopover: jest.fn(),
    setPopoverRef: jest.fn(),
    notify: jest.fn(),
  }),
  useModal: () => ({
    showFormModal: mockShowFormModal,
    dismissFormModal: mockDismissFormModal,
    setLoadingModalState: mockSetLoadingModalState,
  }),
  useTheme: () => ({
    theme: {
      primaryColor: '#000',
      secondaryColor: '#fff',
      backgroundColor: '#fff',
      textColor: '#000',
      primaryFontFamily: 'System',
      secondaryFontFamily: 'System',
    },
  }),
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
}));

// ─── Heavy child component stubs ──────────────────────────────────────────────
jest.mock('../../SetupWizards/HouseSetup', () => ({
  HouseSetup: (props: any) => null,
}));
jest.mock('../../SetupWizards/ChoreSetup', () => () => null);
jest.mock('../../SetupWizards/PhaseSetup/PhaseConfigSetup', () => ({
  PhaseConfigSetup: () => null,
}));
jest.mock('../../SetupWizards/GuestSetup', () => () => null);
jest.mock('../../SetupWizards/ManagerSetupEntity', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../ManagerSettings', () => () => null);
jest.mock('../AdminManagement', () => () => null);

// ─── Component stubs ──────────────────────────────────────────────────────────
jest.mock('../../../components/screen-header', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return ({ header }: { header: string }) =>
    React.createElement(Text, { testID: 'screen-header' }, header);
});

jest.mock('../../../components/rats-interactable-section', () => {
  const React = require('react');
  const { TouchableOpacity, Text } = require('react-native');
  return ({ name, onPress, testID, description }: any) =>
    React.createElement(
      TouchableOpacity,
      {
        onPress,
        testID: testID || `section-${name}`,
        accessibilityLabel: name,
        accessibilityHint: description,
      },
      React.createElement(Text, null, name),
    );
});

jest.mock('../../../components/rats-button/rats-button', () => {
  const React = require('react');
  const { TouchableOpacity, Text } = require('react-native');
  return ({ title, onPress, testID }: any) =>
    React.createElement(
      TouchableOpacity,
      { onPress, testID: testID || `button-${title}` },
      React.createElement(Text, null, title),
    );
});

jest.mock('../../../components/containerized-button', () => ({
  ContainerizedButton: () => null,
}));

// ─── React imports ────────────────────────────────────────────────────────────
import React from 'react';
import { render, fireEvent, within } from '@testing-library/react-native';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import housesReducer from '../../../state/slices/housesSlice';
import guestsReducer from '../../../state/slices/guestsSlice';
import userReducer from '../../../state/slices/userSlice';
import adminReducer from '../../../state/slices/adminSlice';
import authReducer from '../../../state/slices/authSlice';
import themeReducer from '../../../state/slices/themeSlice';
import chatReducer from '../../../state/slices/chatSlice';
import setupReducer from '../../../state/slices/setupSlice';
import notificationsReducer from '../../../state/slices/notificationsSlice';
import meetingsReducer from '../../../state/slices/meetingsSlice';

import HouseSettings from '../HouseSettings';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const BASE_HOUSE: any = {
  id: 'house-1',
  name: 'Recovery House',
  timezone: 'America/Chicago',
  ownerId: 'owner-1',
  adminIds: ['admin-1'],
  superAdminIds: [],
  pendingAdminInvites: [],
  pendingGuestInvites: [],
  lat: 0,
  lng: 0,
  geohash: '',
  street: '1 Main St',
  city: 'Springfield',
  state: 'IL',
  zip: '62701',
  country: 'US',
  health: {},
  monthlyRent: 1000,
  weeklyRent: 250,
  currentCapacity: 2,
  maximumCapacity: 5,
  code: 'TEST01',
  avatar: '',
  imageUrl: '',
  depositsAndFees: 0,
  certified: false,
  phoneNumber: '5551234567',
  rentFrequency: 'both',
  subscriptionStatus: 'active',
  isDemoHouse: false,
  houseType: 'traditional',
  seniorPeerEmails: [],
  managerSetupType: 'operator-only',
  awaitingVerification: [],
  chores: { Bathroom: { name: 'Bathroom', description: 'Clean it.' } },
  phases: {},
  gender: '',
  disputes: {},
  applications: {},
  complaints: {},
  rooms: {},
  baths: 1,
  wifi: false,
  rating: 3,
  createdDate: '2024-01-01',
  lastUpdated: '2024-01-01',
};

// ─── Store factory ────────────────────────────────────────────────────────────

function buildStore(house: any = BASE_HOUSE) {
  mockUseSelectedHouse.mockReturnValue({
    house,
    houseId: house?.id ?? null,
    isLoading: false,
  });
  return configureStore({
    reducer: {
      auth: authReducer,
      theme: themeReducer,
      user: userReducer,
      houses: housesReducer,
      guests: guestsReducer,
      meetings: meetingsReducer,
      admin: adminReducer,
      chat: chatReducer,
      setup: setupReducer,
      notifications: notificationsReducer,
    },
    preloadedState: {
      houses: {
        selectedHouse: house,
        houses: house ? { [house.id]: house } : {},
        selectedHouseId: house?.id ?? null,
        searchedHouses: [],
        loading: false,
        error: null,
      } as any,
      guests: {
        guests: {},
        selectedGuest: null,
        loading: false,
        error: null,
      } as any,
      admin: {
        houseAdmins: {},
        admins: {},
        selectedAdmin: null,
        userAsAdmin: null,
        loading: false,
        error: null,
      } as any,
      user: {
        user: { id: 'user-1', firstName: 'Alice', lastName: 'Manager' },
        loading: false,
        error: null,
        loggedIn: true,
        loggingIn: false,
        loggingInFailed: false,
        signingUp: false,
        signingUpFailed: false,
      } as any,
      setup: {
        selectedHouse: house,
        selectedPhase: null,
        // configureStore's preloadedState replaces (not merges with) the
        // slice's own initialState — omitting `houses` here left it
        // undefined, so updateHouseData's `state.houses[id]` throw only
        // showed up once the HouseSettings.tsx import bug (dispatching a
        // nonexistent action) was fixed and this reducer actually ran.
        houses: house ? { [house.id]: house } : {},
      } as any,
    },
  });
}

// ─── Navigation mock ──────────────────────────────────────────────────────────

const mockNavigation: any = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};

function renderScreen(store: ReturnType<typeof buildStore>, navigation = mockNavigation) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <HouseSettings navigation={navigation} />
      </Provider>
    </QueryClientProvider>,
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('HouseSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseUpdateHouse.mockReturnValue({ ...defaultUpdateHouseMutation });
  });

  // ─── Render ───────────────────────────────────────────────────────────────

  describe('rendering', () => {
    it('renders without crashing', () => {
      const store = buildStore();
      const { getByTestId } = renderScreen(store);
      expect(getByTestId('house-settings-screen')).toBeTruthy();
    });

    it('renders the House Settings screen header', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('House Settings')).toBeTruthy();
    });

    it('renders the Details settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Details')).toBeTruthy();
    });

    it('renders the Chores settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Chores')).toBeTruthy();
    });

    it('renders the Managers settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Managers')).toBeTruthy();
    });

    it('renders the Admin Management settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Admin Management')).toBeTruthy();
    });

    it('renders the Phases settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Phases')).toBeTruthy();
    });

    it('renders the Guests settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Guests')).toBeTruthy();
    });

    it('renders the Payments settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Payments')).toBeTruthy();
    });

    it('renders the Payment Dashboard settings entry', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Payment Dashboard')).toBeTruthy();
    });

    // P5 Task 20, an intended change: Stripe Connect setup (Payments) is a
    // money screen too, and StripeSettings now refuses a peer leader itself.
    it('hides the Payment Dashboard and Payments from a peer leader, who may not see house money', () => {
      mockMayViewHouseMoney = false;
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { queryByText } = renderScreen(store);
        expect(queryByText('Payment Dashboard')).toBeNull();
        expect(queryByText('Payments')).toBeNull();
        // AdminReport refuses a peer leader (portal spec §5, owner 2026-11-09).
        expect(queryByText('Reports')).toBeNull();
      } finally {
        mockRole = ownerRole;
        mockMayViewHouseMoney = true;
      }
    });

    // OPS-042 (owner, 2026-11-27): a manager sees the house's money but not
    // Stripe Connect setup, which the Connect callables keep for owners.
    it('hides Payments (Connect setup) from a manager, who still sees the Payment Dashboard', () => {
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { queryByText, getByText } = renderScreen(store);
        expect(queryByText('Payments')).toBeNull();
        expect(getByText('Payment Dashboard')).toBeTruthy();
      } finally {
        mockRole = ownerRole;
      }
    });

    // OD-5: owners and managers decide whether peer leaders may discharge.
    it('offers the peer-leader discharge setting to an owner and a manager, not a peer leader', () => {
      const owner = renderScreen(buildStore());
      expect(owner.getByTestId('house-settings-peerLeaderDischarge-row')).toBeTruthy();
      owner.unmount();

      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const manager = renderScreen(buildStore());
        expect(manager.getByTestId('house-settings-peerLeaderDischarge-row')).toBeTruthy();
        manager.unmount();

        mockMayViewHouseMoney = false;
        const peerLeader = renderScreen(buildStore());
        expect(peerLeader.queryByTestId('house-settings-peerLeaderDischarge-row')).toBeNull();
      } finally {
        mockRole = ownerRole;
        mockMayViewHouseMoney = true;
      }
    });

    // XL-25: e2e asserts a row is absent by id (iOS merges a row's texts into
    // one accessibility label, so a text match passes vacuously).
    it('gives the owner-only rows stable ids, and a manager none of them', () => {
      const owner = renderScreen(buildStore());
      for (const id of [
        'house-settings-details-row',
        'house-settings-adminManagement-row',
        'house-settings-payments-row',
      ]) {
        expect(owner.getByTestId(id)).toBeTruthy();
      }
      owner.unmount();

      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const manager = renderScreen(buildStore());
        expect(manager.queryByTestId('house-settings-details-row')).toBeNull();
        expect(manager.queryByTestId('house-settings-adminManagement-row')).toBeNull();
        expect(manager.queryByTestId('house-settings-payments-row')).toBeNull();
      } finally {
        mockRole = ownerRole;
      }
    });

    // P5 Tasks 17 and 18: entry points for two screens nothing opened.
    it('renders the CSV import entry next to Guests', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Import residents from CSV')).toBeTruthy();
    });

    // Owner decision 2026-11-27: bulk-adding residents is for owners and
    // managers, not peer leaders.
    it('hides the CSV import entry from a peer leader', () => {
      mockMayViewHouseMoney = false;
      try {
        const store = buildStore();
        const { queryByText } = renderScreen(store);
        expect(queryByText('Import residents from CSV')).toBeNull();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });

    it('renders the Balances entry for owners and managers', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Balances')).toBeTruthy();
    });

    it('hides the Balances entry from a peer leader, who may not see house money', () => {
      mockMayViewHouseMoney = false;
      try {
        const store = buildStore();
        const { queryByText } = renderScreen(store);
        expect(queryByText('Balances')).toBeNull();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });

    // Owner decision 2026-11-27 (#308): managers get the gear, but the
    // owner's entries stay the owner's (house:full-edit): the house's details,
    // its staff and Stripe Connect.
    it("shows a manager the staff entries but not the owner's", () => {
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { queryByText, getByText } = renderScreen(store);
        for (const owners of ['Details', 'Managers', 'Admin Management', 'Payments']) {
          expect(queryByText(owners)).toBeNull();
        }
        for (const staff of [
          'Chores',
          'Phases',
          'Guests',
          'Rent',
          'Payment Dashboard',
          'Shift Log',
        ]) {
          expect(getByText(staff)).toBeTruthy();
        }
      } finally {
        mockRole = ownerRole;
      }
    });

    it("hides the owner's entries from a peer leader too", () => {
      mockMayViewHouseMoney = false;
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { queryByText } = renderScreen(store);
        for (const owners of ['Details', 'Managers', 'Admin Management', 'Payments']) {
          expect(queryByText(owners)).toBeNull();
        }
      } finally {
        mockRole = ownerRole;
        mockMayViewHouseMoney = true;
      }
    });

    // A manager holds the same admin claim as a peer leader; the tier tells
    // them apart (mockMayViewHouseMoney).
    it('shows the CSV import entry to a manager', () => {
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { getByText } = renderScreen(store);
        expect(getByText('Import residents from CSV')).toBeTruthy();
      } finally {
        mockRole = ownerRole;
      }
    });

    it('shows the Balances entry to a manager', () => {
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { getByText } = renderScreen(store);
        expect(getByText('Balances')).toBeTruthy();
      } finally {
        mockRole = ownerRole;
      }
    });

    // Reports is registered at manager rank (guardedScreens.ts), so its entry
    // shows only where the screen would open.
    it('shows Reports to a manager', () => {
      const ownerRole = mockRole;
      mockRole = { 'house-1': 'admin' };
      try {
        const store = buildStore();
        const { getByText } = renderScreen(store);
        expect(getByText('Reports')).toBeTruthy();
      } finally {
        mockRole = ownerRole;
      }
    });

    it('hides Reports from a peer leader, whom AdminReport refuses', () => {
      mockMayViewHouseMoney = false;
      try {
        const store = buildStore();
        const { queryByText } = renderScreen(store);
        expect(queryByText('Reports')).toBeNull();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });

    it('renders the Done button', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      expect(getByText('Done')).toBeTruthy();
    });

    // Android edge-to-edge: the footer card sits at the screen bottom, under
    // the navigation bar, unless it pads for the bottom inset.
    it('pads the Done footer for the bottom safe-area inset', () => {
      const store = buildStore();
      const { getByTestId } = renderScreen(store);
      expect(getByTestId('house-settings-done-footer').props.edges).toEqual(['bottom']);
    });

    // Ten entries outgrow a phone screen; a plain View clipped the footer.
    it('scrolls the settings list and keeps the Done footer outside it', () => {
      const store = buildStore();
      const { getByTestId } = renderScreen(store);
      const list = within(getByTestId('house-settings-list'));
      expect(list.getByText('Shift Log')).toBeTruthy();
      expect(list.queryByText('Done')).toBeNull();
    });
  });

  // ─── Navigation ───────────────────────────────────────────────────────────

  describe('navigation handlers', () => {
    it('navigates to StripeSettings when Payments entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Payments'));
      expect(mockNavigation.navigate).toHaveBeenCalledWith('stripeSettings');
    });

    it('navigates to PaymentDashboard when Payment Dashboard entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Payment Dashboard'));
      expect(mockNavigation.navigate).toHaveBeenCalledWith('paymentDashboard');
    });

    it('navigates to RentSettings when the Rent entry is pressed', () => {
      const store = buildStore();
      const { getByTestId } = renderScreen(store);
      fireEvent.press(getByTestId('rent-settings-section'));
      expect(mockNavigation.navigate).toHaveBeenCalledWith('rentSettings');
    });

    // Rent spec §4.1: a house with charging off prompts the manager to set it up.
    it('the Rent entry says rent is not set up while charging is off', () => {
      const store = buildStore({ ...BASE_HOUSE, rentFrequency: 'both' });
      const { getByTestId } = renderScreen(store);
      expect(getByTestId('rent-settings-section').props.accessibilityHint).toBe(
        'Not set up: residents are not charged rent',
      );
    });

    it('the Rent entry describes the schedule once charging is on', () => {
      const store = buildStore({ ...BASE_HOUSE, rentFrequency: 'weekly', weeklyRent: 175 });
      const { getByTestId } = renderScreen(store);
      expect(getByTestId('rent-settings-section').props.accessibilityHint).toBe(
        'Rent schedule and price',
      );
    });

    it('navigates to GuestImport when the CSV import entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Import residents from CSV'));
      expect(mockNavigation.navigate).toHaveBeenCalledWith('guestImport');
    });

    it('navigates to BalanceDashboard when the Balances entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Balances'));
      expect(mockNavigation.navigate).toHaveBeenCalledWith('balanceDashboard');
    });

    it('calls navigation.goBack when Done button is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Done'));
      expect(mockNavigation.goBack).toHaveBeenCalled();
    });
  });

  // ─── Modal interactions ───────────────────────────────────────────────────

  describe('modal interactions', () => {
    it('opens a form modal when Details entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Details'));
      expect(mockShowFormModal).toHaveBeenCalled();
    });

    it('opens a form modal when Chores entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Chores'));
      expect(mockShowFormModal).toHaveBeenCalled();
    });

    it('opens a form modal when Managers entry is pressed', () => {
      const store = buildStore();
      const { getByTestId } = renderScreen(store);
      fireEvent.press(getByTestId('managers-section'));
      expect(mockShowFormModal).toHaveBeenCalled();
    });

    it('opens a form modal when Admin Management entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Admin Management'));
      expect(mockShowFormModal).toHaveBeenCalled();
    });

    it('opens a form modal when Phases entry is pressed', () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Phases'));
      expect(mockShowFormModal).toHaveBeenCalled();
    });

    it('opens a form modal when Guests entry is pressed', () => {
      const store = buildStore();
      const { getByTestId } = renderScreen(store);
      fireEvent.press(getByTestId('manage-guests-button'));
      expect(mockShowFormModal).toHaveBeenCalled();
    });
  });

  // ─── Loading state ────────────────────────────────────────────────────────

  describe('loading / error state', () => {
    it('calls setLoadingModalState when the house update mutation is pending', () => {
      mockUseUpdateHouse.mockReturnValue({
        ...defaultUpdateHouseMutation,
        isPending: true,
      });
      const store = buildStore();
      renderScreen(store);
      expect(mockSetLoadingModalState).toHaveBeenCalled();
      const callArgs = mockSetLoadingModalState.mock.calls[0];
      expect(callArgs[0]).toBe(true);
    });

    it('passes an error message to setLoadingModalState when the mutation errors', () => {
      mockUseUpdateHouse.mockReturnValue({
        ...defaultUpdateHouseMutation,
        isError: true,
        error: new Error('update failed'),
      });
      const store = buildStore();
      renderScreen(store);
      // setLoadingModalState is called in a useEffect; verify it was called
      expect(mockSetLoadingModalState).toHaveBeenCalled();
      const callArgs = mockSetLoadingModalState.mock.calls[0];
      // 4th argument (index 3) is the error string or null
      expect(callArgs[3]).toBeTruthy();
    });

    it('passes null error to setLoadingModalState when there is no error', () => {
      const store = buildStore();
      renderScreen(store);
      const callArgs = mockSetLoadingModalState.mock.calls[0];
      expect(callArgs[3]).toBeNull();
    });
  });

  // ─── House submission ─────────────────────────────────────────────────────
  // Regression coverage for 2026-07-05: handleHouseSubmission/handlePhaseSubmit
  // previously dispatched a nonexistent `updateHouseSettings` thunk and threw
  // at call time. showFormModal is mocked (it never mounts its children), so
  // we read the real handleSubmit/handlePhaseSubmit off the JSX element it
  // was called with instead of rendering the stubbed child component.
  describe('house submission', () => {
    it('calls the real update-house mutation instead of throwing', async () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Details'));

      const houseSetupElement = mockShowFormModal.mock.calls[0][0];
      await houseSetupElement.props.handleSubmit(BASE_HOUSE);

      // Rent is left to the Rent screen (see below).
      const { rentFrequency, weeklyRent, monthlyRent, ...withoutRent } = BASE_HOUSE;
      expect(defaultUpdateHouseMutation.mutateAsync).toHaveBeenCalledWith({
        houseId: BASE_HOUSE.id,
        values: withoutRent,
      });
    });

    // A Details, Chores or Guests save starts from a cached copy of the house. Sending its
    // rent back would undo a schedule or price the Rent screen saved meanwhile.
    it('never writes rentFrequency, weeklyRent or monthlyRent from a whole-house save', async () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Details'));
      const houseSetupElement = mockShowFormModal.mock.calls[0][0];
      await houseSetupElement.props.handleSubmit({
        ...BASE_HOUSE,
        rentFrequency: 'weekly',
        weeklyRent: 175,
        monthlyRent: 800,
      });
      const { values } = (defaultUpdateHouseMutation.mutateAsync as jest.Mock).mock.calls[0][0];
      expect(values).not.toHaveProperty('rentFrequency');
      expect(values).not.toHaveProperty('weeklyRent');
      expect(values).not.toHaveProperty('monthlyRent');
      expect(values).toMatchObject({ name: BASE_HOUSE.name });
    });

    it('submits phase updates through the real update-house mutation', async () => {
      const store = buildStore();
      const { getByText } = renderScreen(store);
      fireEvent.press(getByText('Phases'));

      const phaseConfigElement = mockShowFormModal.mock.calls[0][0];
      await phaseConfigElement.props.handlePhaseSubmit();

      expect(defaultUpdateHouseMutation.mutateAsync).toHaveBeenCalledWith({
        houseId: BASE_HOUSE.id,
        values: { phases: BASE_HOUSE.phases },
      });
    });
  });
});

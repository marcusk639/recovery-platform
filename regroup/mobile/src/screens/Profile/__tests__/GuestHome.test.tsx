/**
 * GuestHome Screen Tests
 *
 * Covers:
 *  - Renders loading indicator when guests or house are loading
 *  - Renders empty state (EmptyScreen) when there is no selected guest
 *  - Renders the main overview screen when guest and house are loaded
 *  - Renders stat cards (meetings, job, chores, sponsor)
 *  - Renders pay-rent and payment-history cards
 *  - Admin-only "Export Compliance Report" card is shown for admins
 *  - Admin-only "Export Compliance Report" card is hidden for non-admins
 *  - Navigation is called when a stat card is pressed
 */

// ─── useSelectedHouse / useSelectedGuest mocks ───────────────────────────────
const mockUseSelectedHouse = jest.fn();
const mockUseSelectedGuest = jest.fn();

jest.mock("../../../hooks/useSelectedHouse", () => ({
  useSelectedHouse: () => mockUseSelectedHouse(),
}));
jest.mock("../../../hooks/useSelectedGuest", () => ({
  useSelectedGuest: () => mockUseSelectedGuest(),
}));
let mockGuestListLoading = false;
jest.mock("../../../hooks/useDefaultGuestSelection", () => ({
  useDefaultGuestSelection: () => ({ isLoading: mockGuestListLoading }),
}));

// ─── Navigation mock ──────────────────────────────────────────────────────────
jest.mock("@react-navigation/native-stack", () => ({}));

// ─── Context mocks ────────────────────────────────────────────────────────────
const mockShowFormModal = jest.fn();

jest.mock("../../../context", () => ({
  useModal: () => ({
    showFormModal: mockShowFormModal,
    dismissFormModal: jest.fn(),
    setLoadingModalState: jest.fn(),
  }),
  useTheme: () => ({
    theme: {
      primaryFontFamily: "System",
      secondaryFontFamily: "System",
      primaryColor: "#000",
      secondaryColor: "#fff",
      tertiaryColor: "#ccc",
      backgroundColor: "#fff",
      textColor: "#000",
      logoTintColor: "#fff",
    },
  }),
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en", changeLanguage: jest.fn() },
  }),
}));

// ─── Auth context mock ─────────────────────────────────────────────────────────
// Default: isAdmin returns false (guest view). Override per-test as needed.
const mockIsAdmin = jest.fn(() => false);

jest.mock("../../../context/auth", () => ({
  AuthConsumer: ({ children }: { children: (ctx: any) => any }) =>
    children({ token: { role: { "house-1": "guest" }, claims: {} } }),
}));

jest.mock("../../../util/roles", () => ({
  isAdmin: (...args: any[]) => (mockIsAdmin as any)(...args),
}));

// Owners and managers may see a resident's payments; peer leaders may not.
let mockMayViewHouseMoney = true;
jest.mock("../../../state/queries/houseTierQueries", () => ({
  useMayViewHouseMoney: () => mockMayViewHouseMoney,
  // Its own rules (own record, rank) are pinned in houseTierQueries.test.ts.
  useMayEditGuestMoney: (guest: any) =>
    mockMayViewHouseMoney && guest?.userId !== "admin-1",
}));

// The rate field has its own suite (components/custom-rent); here only whether it shows.
jest.mock("../../../components/custom-rent/CustomRentField", () => {
  const React = require("react");
  const { View } = require("react-native");
  return (props: any) =>
    React.createElement(View, { testID: "custom-rent-field-stub", guestId: props.guest?.id });
});

// ─── Activity hooks ────────────────────────────────────────────────────────────
const mockUseWeekSummary = jest.fn();
const mockUseComplianceCheck = jest.fn();

jest.mock("../../../hooks/activity/useWeekSummary", () => ({
  useWeekSummary: (...args: any[]) => mockUseWeekSummary(...args),
}));

jest.mock("../../../hooks/activity/useCurrentWeek", () => ({
  useCurrentWeek: () => ({
    startDate: "2026-02-16",
    endDate: "2026-02-22",
    weekNumber: 8,
    year: 2026,
  }),
}));

jest.mock("../../../state/queries/activityQueries", () => ({
  useComplianceCheck: (...args: any[]) => mockUseComplianceCheck(...args),
  useWeekSummary: jest.fn(() => ({
    data: null,
    isLoading: false,
    isError: false,
    error: null,
  })),
}));

// ─── React Query mocks ────────────────────────────────────────────────────────
jest.mock("../../../state/queries", () => ({
  useGuest: jest.fn(() => ({ data: null, isLoading: false, error: null })),
  useGuests: jest.fn(() => ({ data: {}, isLoading: false, error: null })),
}));

// ─── reportExport mock ────────────────────────────────────────────────────────
const mockExportWeeklyReportPDF = jest.fn(() => Promise.resolve("/tmp/report.pdf"));
const mockIsPDFExportAvailable = jest.fn(() => true);
jest.mock("../../../services/reportExport", () => ({
  exportWeeklyReportPDF: (...args: any[]) => mockExportWeeklyReportPDF(...(args as [])),
  isPDFExportAvailable: () => mockIsPDFExportAvailable(),
}));

// ─── weeklyReportRecord mock (records the report on the server, then builds it) ─
const mockExportRecordedWeeklyReport = jest.fn((_params: any) =>
  Promise.resolve("/tmp/report.pdf")
);
jest.mock("../../../services/weeklyReportRecord", () => ({
  exportRecordedWeeklyReport: (params: any) =>
    mockExportRecordedWeeklyReport(params),
}));

// ─── local file helpers (M2) ─────────────────────────────────────────────────
const mockSaveFileToDevice = jest.fn((_options: any) => Promise.resolve(true));
const mockDiscardLocalFile = jest.fn((_path: any) => Promise.resolve());
jest.mock("../../../services/localFiles", () => ({
  saveFileToDevice: (options: any) => mockSaveFileToDevice(options),
  discardLocalFile: (path: any) => mockDiscardLocalFile(path),
}));

// ─── react-native-html-to-pdf mock ───────────────────────────────────────────
jest.mock("react-native-html-to-pdf", () => ({
  generatePDF: jest.fn(() => Promise.resolve({ filePath: "/tmp/report.pdf" })),
}));

// ─── Notification library mock ───────────────────────────────────────────────
jest.mock("react-native-notify-kit", () =>
  require("react-native-notify-kit/jest-mock")
);

const mockScheduleRentReminder = jest.fn();
const mockCancelRentReminder = jest.fn();

jest.mock("../../../services/notifications/rentReminder", () => ({
  scheduleRentReminder: (...args: any[]) => mockScheduleRentReminder(...args),
  cancelRentReminder: (...args: any[]) => mockCancelRentReminder(...args),
}));

// ─── Component stubs ──────────────────────────────────────────────────────────
jest.mock("../../../components/rats-scroll-view", () => {
  const { ScrollView } = require("react-native");
  return (props: any) => {
    const { testID, children, contentContainerStyle, ...rest } = props;
    return (
      <ScrollView testID={testID} {...rest}>
        {children}
      </ScrollView>
    );
  };
});

jest.mock("../../../components/screen-header", () => {
  const { View, Text } = require("react-native");
  return ({ header }: any) => (
    <View testID="screen-header">
      <Text>{header}</Text>
    </View>
  );
});

jest.mock("../../../components/rats-text", () => ({
  RatsText: ({ text }: any) => {
    const { Text } = require("react-native");
    return <Text>{text || ""}</Text>;
  },
}));

jest.mock(
  "../../../components/rats-loading-indicator/rats-loading-indicator",
  () => {
    const { View } = require("react-native");
    return () => <View testID="loading-indicator" />;
  }
);

jest.mock("../../../components/empty-screen", () => {
  const { View, TouchableOpacity, Text } = require("react-native");
  return ({ message, buttonTitle, onPress }: any) => (
    <View testID="empty-screen">
      <Text testID="empty-screen-message">{message}</Text>
      <TouchableOpacity testID="empty-screen-button" onPress={onPress}>
        <Text>{buttonTitle}</Text>
      </TouchableOpacity>
    </View>
  );
});

jest.mock("../../../components/week-stat-summary", () => {
  const { View } = require("react-native");
  return ({ percentage }: any) => (
    <View
      testID="week-stat-summary"
      accessibilityValue={{ text: String(percentage) }}
    />
  );
});

jest.mock("../../../components/rats-icon", () => ({
  RatsIcon: ({ testID, name }: any) => {
    const { View } = require("react-native");
    return <View testID={testID || `icon-${name}`} />;
  },
  ClickableIcon: ({ testID, containerProps }: any) => {
    const { TouchableOpacity } = require("react-native");
    return (
      <TouchableOpacity
        testID={testID || "clickable-icon"}
        onPress={containerProps?.onPress}
      />
    );
  },
}));

jest.mock("../../../components/rats-icon/boxed-icon", () => {
  const { View } = require("react-native");
  return ({ name }: any) => <View testID={`boxed-icon-${name}`} />;
});

jest.mock("../../../components/compliance-indicator", () => ({
  ComplianceBreakdown: ({ testID }: any) => {
    const { View } = require("react-native");
    return <View testID={testID || "compliance-breakdown"} />;
  },
}));

// ─── React imports (after mocks) ──────────────────────────────────────────────
import React from "react";
import { render, fireEvent, act, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import housesReducer from "../../../state/slices/housesSlice";
import guestsReducer from "../../../state/slices/guestsSlice";
import userReducer from "../../../state/slices/userSlice";
import adminReducer from "../../../state/slices/adminSlice";
import authReducer from "../../../state/slices/authSlice";
import themeReducer from "../../../state/slices/themeSlice";
import chatReducer from "../../../state/slices/chatSlice";
import setupReducer from "../../../state/slices/setupSlice";
import notificationsReducer from "../../../state/slices/notificationsSlice";
import meetingsReducer from "../../../state/slices/meetingsSlice";

import GuestHome from "../GuestHome";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const BASE_HOUSE: any = {
  id: "house-1",
  name: "Recovery House",
  adminIds: ["admin-1"],
  superAdminIds: [],
  pendingAdminInvites: [],
  timezone: "",
  ownerId: "owner-1",
  lat: 0,
  lng: 0,
  geohash: "",
  street: "1 Main St",
  city: "Springfield",
  state: "IL",
  zip: "62701",
  country: "US",
  health: {},
  monthlyRent: 1000,
  weeklyRent: 250,
  currentCapacity: 2,
  maximumCapacity: 5,
  code: "TEST01",
  avatar: "",
  imageUrl: "",
  depositsAndFees: 0,
  certified: false,
  phoneNumber: "5551234567",
  rentFrequency: "both",
  subscriptionStatus: "active",
  isDemoHouse: false,
  houseType: "traditional",
  seniorPeerEmails: [],
  managerSetupType: "operator-only",
  awaitingVerification: [],
  chores: {},
  phases: {
    "1": {
      name: "Phase 1",
      rules: {
        meetings: 3,
        work: 20,
        chore: 1,
        supporter: true,
        medications: false,
      },
    },
  },
  gender: "",
  disputes: {},
  applications: {},
  complaints: {},
  rooms: {},
  baths: 1,
  wifi: false,
  rating: 3,
  stripeAccountId: null,
  stripeStatus: "not_connected",
  createdDate: "2024-01-01",
  lastUpdated: "2024-01-01",
};

const BASE_GUEST: any = {
  id: "guest-1",
  userId: "user-1",
  firstName: "Alice",
  lastName: "Smith",
  email: "alice@example.com",
  houseId: "house-1",
  phase: 1,
  step: 3,
  avatar: "",
  rentOwed: 0,
  choreFees: 0,
  currentWeek: null,
};

const WEEK_SUMMARY_DATA: any = {
  guestId: "guest-1",
  houseId: "house-1",
  startDate: "2026-02-16",
  stats: {
    meetingsAttended: 2,
    hoursWorked: 15,
    choresCompleted: 1,
    primarySupporterMet: 1,
    medicationTaken: 0,
  },
};

// ─── Store builder ─────────────────────────────────────────────────────────────

interface BuildStoreOptions {
  selectedGuest?: any;
  house?: any;
  requestingGuests?: boolean;
  requestingHouse?: boolean;
}

function buildStore({
  selectedGuest = BASE_GUEST,
  house = BASE_HOUSE,
  requestingGuests = false,
  requestingHouse = false,
}: BuildStoreOptions = {}) {
  mockUseSelectedHouse.mockReturnValue({
    house,
    houseId: house?.id ?? null,
    isLoading: requestingHouse,
  });
  mockUseSelectedGuest.mockReturnValue({
    guest: selectedGuest ?? null,
    guestId: selectedGuest?.id ?? null,
    isLoading: requestingGuests,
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
        searchedHouses: [],
        loading: false,
        error: null,
        requestingHouse,
        requestingHouseFailed: false,
        requestingHouses: false,
        requestingHousesSuccessful: false,
        requestingHousesFailed: false,
        searchingHouses: false,
        searchingHousesSuccessful: false,
        searchingHousesFailed: false,
        creatingHouse: false,
        creatingHouseSuccessful: false,
        creatingHouseFailed: false,
        updatingHouse: false,
        updatingHouseSuccessful: false,
        updatingHouseFailed: false,
      } as any,
      guests: {
        guests: selectedGuest ? { [selectedGuest.id]: selectedGuest } : {},
        selectedGuest: selectedGuest ?? null,
        userAsGuest: null,
        status: requestingGuests ? "loading" : "idle",
        error: null,
        updateStatus: "idle",
        createStatus: "idle",
        deleteStatus: "idle",
        customizePhaseStatus: "idle",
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
        user: {
          id: "admin-1",
          firstName: "Admin",
          lastName: "User",
          isAdmin: false,
        },
        loading: false,
        error: null,
        loggedIn: true,
        loggingIn: false,
        loggingInFailed: false,
        signingUp: false,
        signingUpFailed: false,
      } as any,
    },
  });
}

function buildQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
}

const mockNavigation: any = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};

function renderScreen(storeOptions: BuildStoreOptions = {}) {
  const store = buildStore(storeOptions);
  const queryClient = buildQueryClient();
  return render(
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <GuestHome navigation={mockNavigation} />
      </QueryClientProvider>
    </Provider>
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("GuestHome", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsAdmin.mockReturnValue(false);

    // Default activity hooks: no summary loaded
    mockUseWeekSummary.mockReturnValue({
      summary: null,
      loading: false,
      error: null,
      refetch: jest.fn(),
    });

    mockUseComplianceCheck.mockReturnValue({
      data: null,
      status: "incomplete-data",
      isLoading: false,
      isError: false,
      error: null,
    });
  });

  // ─── Loading state ─────────────────────────────────────────────────────────
  describe("loading state", () => {
    it("renders loading indicator when guests are loading", () => {
      const { getByTestId } = renderScreen({ requestingGuests: true });
      expect(getByTestId("loading-indicator")).toBeTruthy();
    });

    it("renders loading indicator when house is loading", () => {
      const { getByTestId } = renderScreen({ requestingHouse: true });
      expect(getByTestId("loading-indicator")).toBeTruthy();
    });

    it("renders loading indicator when house is null", () => {
      const { getByTestId } = renderScreen({ house: null });
      expect(getByTestId("loading-indicator")).toBeTruthy();
    });

    it("shows loading, not the empty message, while the guest list loads", () => {
      mockGuestListLoading = true;
      const { getByTestId, queryByTestId } = renderScreen({ selectedGuest: null });
      mockGuestListLoading = false;
      expect(getByTestId("loading-indicator")).toBeTruthy();
      expect(queryByTestId("empty-screen")).toBeNull();
    });

    it("does not render the overview screen while loading", () => {
      const { queryByTestId } = renderScreen({ requestingGuests: true });
      expect(queryByTestId("guest-overview-screen")).toBeNull();
    });
  });

  // ─── Empty state ───────────────────────────────────────────────────────────
  describe("empty state (no guest)", () => {
    it("renders the EmptyScreen when there is no selected guest", () => {
      const { getByTestId } = renderScreen({ selectedGuest: null });
      expect(getByTestId("empty-screen")).toBeTruthy();
    });

    it('shows the "No guests in this house" message', () => {
      const { getByTestId } = renderScreen({ selectedGuest: null });
      expect(getByTestId("empty-screen-message").props.children).toBe(
        "No guests in this house"
      );
    });

    it("navigates to SendInvites when the empty-state button is pressed", () => {
      const { getByTestId } = renderScreen({ selectedGuest: null });
      fireEvent.press(getByTestId("empty-screen-button"));
      expect(mockNavigation.navigate).toHaveBeenCalledWith("sendInvites");
    });

    it("does not render the overview screen in empty state", () => {
      const { queryByTestId } = renderScreen({ selectedGuest: null });
      expect(queryByTestId("guest-overview-screen")).toBeNull();
    });
  });

  // ─── Main overview renders ─────────────────────────────────────────────────
  describe("main overview", () => {
    it("renders the overview screen when guest and house are loaded", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("guest-overview-screen")).toBeTruthy();
    });

    it("renders the week-summary card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("week-summary-card")).toBeTruthy();
    });

    it("renders the header with the guest name", () => {
      const { getByText } = renderScreen();
      // Header shows "Alice S."
      expect(getByText("Alice S.")).toBeTruthy();
    });
  });

  // ─── Stat cards ────────────────────────────────────────────────────────────
  describe("stat cards", () => {
    it("renders the meetings card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("meetings-card")).toBeTruthy();
    });

    it("renders the job-status card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("job-status-card")).toBeTruthy();
    });

    it("renders the chores card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("chores-card")).toBeTruthy();
    });

    it("renders the sponsor card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("sponsor-card")).toBeTruthy();
    });

    it("renders the pay-rent card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("pay-rent-card")).toBeTruthy();
    });

    it("renders the payment-history card", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("payment-history-card")).toBeTruthy();
    });

    // The store's signed-in user is "admin-1"; BASE_GUEST belongs to "user-1".
    // Pay Rent shows the resident's balance and opens their payment history.
    it("hides another resident's payment history and Pay Rent from staff who may not see house money", () => {
      mockMayViewHouseMoney = false;
      try {
        const { queryByTestId } = renderScreen();
        expect(queryByTestId("payment-history-card")).toBeNull();
        expect(queryByTestId("pay-rent-card")).toBeNull();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });

    it("shows a peer leader their own payment history and Pay Rent", () => {
      mockMayViewHouseMoney = false;
      try {
        const { getByTestId } = renderScreen({
          selectedGuest: { ...BASE_GUEST, userId: "admin-1" },
        });
        expect(getByTestId("payment-history-card")).toBeTruthy();
        expect(getByTestId("pay-rent-card")).toBeTruthy();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });
  });

  // ─── Week summary data ─────────────────────────────────────────────────────
  describe("with week summary data", () => {
    beforeEach(() => {
      mockUseWeekSummary.mockReturnValue({
        summary: WEEK_SUMMARY_DATA,
        loading: false,
        error: null,
        refetch: jest.fn(),
      });
    });

    it("renders the overview screen with summary data available", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("guest-overview-screen")).toBeTruthy();
    });

    it("renders the week-stat-summary component", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("week-stat-summary")).toBeTruthy();
    });
  });

  // ─── Navigation ────────────────────────────────────────────────────────────
  describe("navigation from stat cards", () => {
    it("navigates when meetings card is pressed", () => {
      const { getByTestId } = renderScreen();
      fireEvent.press(getByTestId("meetings-card"));
      expect(mockNavigation.navigate).toHaveBeenCalled();
    });

    it("navigates when chores card is pressed", () => {
      const { getByTestId } = renderScreen();
      fireEvent.press(getByTestId("chores-card"));
      expect(mockNavigation.navigate).toHaveBeenCalled();
    });

    it("navigates to PaymentHistory when payment-history card is pressed", () => {
      const { getByTestId } = renderScreen();
      fireEvent.press(getByTestId("payment-history-card"));
      expect(mockNavigation.navigate).toHaveBeenCalledWith("paymentHistory");
    });
  });

  // ─── Rate and balance (rent spec §4.6) ──────────────────────────────────
  // The store's signed-in user is "admin-1"; BASE_GUEST belongs to "user-1".
  describe("rate and balance", () => {
    it("shows a manager the Balance edit and the rate field on another resident", () => {
      const { getByTestId } = renderScreen();
      expect(getByTestId("guest-balance-card")).toBeTruthy();
      expect(getByTestId("custom-rent-field-stub")).toBeTruthy();
    });

    it("opens the Balance edit", () => {
      const { getByTestId } = renderScreen();
      fireEvent.press(getByTestId("guest-balance-card"));
      expect(mockNavigation.navigate).toHaveBeenCalledWith("guestBalance");
    });

    it("hides both from a peer leader", () => {
      mockMayViewHouseMoney = false;
      try {
        const { queryByTestId } = renderScreen();
        expect(queryByTestId("guest-balance-card")).toBeNull();
        expect(queryByTestId("custom-rent-field-stub")).toBeNull();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });

    it("hides both on the manager's own resident record", () => {
      const { queryByTestId } = renderScreen({
        selectedGuest: { ...BASE_GUEST, userId: "admin-1" },
      });
      expect(queryByTestId("guest-balance-card")).toBeNull();
      expect(queryByTestId("custom-rent-field-stub")).toBeNull();
    });
  });

  // ─── Pay rent — stripe not connected ─────────────────────────────────────
  describe("pay rent card", () => {
    it('renders pay-rent card with "No balance due" when rentOwed is 0', () => {
      const { getByTestId, getByText } = renderScreen();
      expect(getByTestId("pay-rent-card")).toBeTruthy();
      expect(getByText("No balance due")).toBeTruthy();
    });

    it("renders pay-rent card with amount due when rentOwed > 0", () => {
      // rentOwed/choreFees are stored in cents (formatCentsAsCurrency) —
      // 50000 cents = $500.00, matching the prior cents/dollars fix.
      const guestWithRent = { ...BASE_GUEST, rentOwed: 50000, choreFees: 0 };
      const { getByText } = renderScreen({ selectedGuest: guestWithRent });
      expect(getByText("$500.00 due")).toBeTruthy();
    });

    // M3: a credit (OD-4) is shown as a credit, not as "No balance due".
    it("shows a credit balance as a credit", () => {
      const guestWithCredit = { ...BASE_GUEST, rentOwed: -2500, choreFees: 0 };
      const { getByText } = renderScreen({ selectedGuest: guestWithCredit });
      expect(getByText("$25.00 credit")).toBeTruthy();
    });
  });

  // ─── Owner/manager-only export card ────────────────────────────────────────
  describe("export compliance report (owners and managers only)", () => {
    it("shows the export card when the user is an admin", () => {
      mockIsAdmin.mockReturnValue(true);
      const { getByTestId } = renderScreen();
      expect(getByTestId("export-compliance-report-card")).toBeTruthy();
    });

    it("does not show the export card for non-admins", () => {
      mockIsAdmin.mockReturnValue(false);
      const { queryByTestId } = renderScreen();
      expect(queryByTestId("export-compliance-report-card")).toBeNull();
    });

    // Owner decision 2026-12-15: Reports are for owners and managers
    // (2026-11-09), so a peer leader (staff claim, no owner/manager tier) gets
    // no card; the server refuses them either way.
    it("does not show the export card to a peer leader", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = false;
      try {
        const { queryByTestId } = renderScreen();
        expect(queryByTestId("export-compliance-report-card")).toBeNull();
      } finally {
        mockMayViewHouseMoney = true;
      }
    });

    // M2: export is off on iOS (reportExport isPDFExportAvailable), so the card
    // must not be offered there.
    it("does not show the export card where PDF export is unavailable", () => {
      mockIsAdmin.mockReturnValue(true);
      mockIsPDFExportAvailable.mockReturnValueOnce(false);
      const { queryByTestId } = renderScreen();
      expect(queryByTestId("export-compliance-report-card")).toBeNull();
    });

    // M2: React Native's Share drops `url` on Android, so the PDF was never
    // sent. The file is saved through the system dialog, then deleted.
    describe("with a week to export", () => {
      beforeEach(() => {
        mockIsAdmin.mockReturnValue(true);
        mockIsPDFExportAvailable.mockReturnValue(true);
        // GuestHome reads the week from activityQueries' useWeekSummary.
        jest
          .requireMock("../../../state/queries/activityQueries")
          .useWeekSummary.mockReturnValue({
            data: WEEK_SUMMARY_DATA,
            isLoading: false,
            isError: false,
          });
      });
      afterEach(() => {
        jest
          .requireMock("../../../state/queries/activityQueries")
          .useWeekSummary.mockReturnValue({ data: null, isLoading: false, isError: false });
      });

      const BASIS = { recipient: "County Drug Court", purpose: "Weekly check-in" };
      // Tap the card, then submit the recipient and purpose form it opens.
      const exportWith = async (getByTestId: any, basis: object = BASIS) => {
        await act(async () => {
          fireEvent.press(getByTestId("export-compliance-report-card"));
        });
        const [form] = mockShowFormModal.mock.calls[mockShowFormModal.mock.calls.length - 1];
        await act(async () => {
          form.props.onSubmit(basis);
        });
      };

      it("asks who the report is for and why before building or recording anything", async () => {
        mockShowFormModal.mockClear();
        const { getByTestId } = renderScreen();
        await act(async () => {
          fireEvent.press(getByTestId("export-compliance-report-card"));
        });
        expect(mockShowFormModal).toHaveBeenCalledWith(expect.anything(), "Export Compliance Report");
        expect(mockExportRecordedWeeklyReport).not.toHaveBeenCalled();
        expect(mockSaveFileToDevice).not.toHaveBeenCalled();
      });

      it("records the report for this resident's week with the recipient and purpose", async () => {
        mockExportRecordedWeeklyReport.mockClear();
        const { getByTestId } = renderScreen();
        await exportWith(getByTestId);
        await waitFor(() => expect(mockDiscardLocalFile).toHaveBeenCalledWith("/tmp/report.pdf"));
        expect(mockExportRecordedWeeklyReport).toHaveBeenCalledWith(
          expect.objectContaining({
            houseId: expect.any(String),
            guest: expect.objectContaining({ id: expect.any(String) }),
            weekStart: "2026-02-16",
            basis: BASIS,
          })
        );
      });

      it("saves nothing and shows a fixed message when the server refuses the record", async () => {
        const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        mockSaveFileToDevice.mockClear();
        mockExportRecordedWeeklyReport.mockRejectedValueOnce(
          Object.assign(new Error("Resident Jane Doe: internal detail"), {
            code: "permission-denied",
          })
        );
        const { getByTestId } = renderScreen();
        await exportWith(getByTestId);
        await waitFor(() => expect(alertSpy).toHaveBeenCalled());
        expect(alertSpy).toHaveBeenCalledWith(
          "Export Failed",
          "Only the house's owners and managers can export compliance reports."
        );
        expect(mockSaveFileToDevice).not.toHaveBeenCalled();
        alertSpy.mockRestore();
      });

      it("saves the generated PDF as a file, then deletes the app's copy", async () => {
        const { getByTestId } = renderScreen();
        await exportWith(getByTestId);
        await waitFor(() => expect(mockDiscardLocalFile).toHaveBeenCalledWith("/tmp/report.pdf"));
        expect(mockSaveFileToDevice).toHaveBeenCalledWith({
          path: "/tmp/report.pdf",
          fileName: "Compliance report 2026-02-16.pdf",
          mimeType: "application/pdf",
        });
      });

      it("deletes the app's copy when saving fails, and says so", async () => {
        const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        mockSaveFileToDevice.mockRejectedValueOnce(new Error("Could not save the file."));
        const { getByTestId } = renderScreen();
        await exportWith(getByTestId);
        await waitFor(() => expect(mockDiscardLocalFile).toHaveBeenCalledWith("/tmp/report.pdf"));
        expect(alertSpy).toHaveBeenCalledWith("Export Failed", "Could not save the file.");
        alertSpy.mockRestore();
      });

      it("says nothing when the user cancels the save dialog", async () => {
        const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        mockSaveFileToDevice.mockResolvedValueOnce(false);
        const { getByTestId } = renderScreen();
        await exportWith(getByTestId);
        await waitFor(() => expect(mockDiscardLocalFile).toHaveBeenCalledWith("/tmp/report.pdf"));
        expect(alertSpy).not.toHaveBeenCalled();
        alertSpy.mockRestore();
      });
    });
  });

  // OD-5: a peer leader discharges only where the house allows it
  // (houses/{id}.peerLeadersCanDischarge); owners and managers always may.
  describe("discharge resident (OD-5)", () => {
    afterEach(() => {
      mockMayViewHouseMoney = true;
    });

    it("shows the discharge card to an owner or manager", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = true;
      const { getByTestId } = renderScreen();
      expect(getByTestId("discharge-resident-card")).toBeTruthy();
    });

    it("hides it from a peer leader when the house setting is absent or off", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = false;
      for (const setting of [undefined, false]) {
        const { queryByTestId, unmount } = renderScreen({
          house: { ...BASE_HOUSE, peerLeadersCanDischarge: setting } as any,
        });
        expect(queryByTestId("discharge-resident-card")).toBeNull();
        unmount();
      }
    });

    it("shows it to a peer leader when the house allows it", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = false;
      const { getByTestId } = renderScreen({
        house: { ...BASE_HOUSE, peerLeadersCanDischarge: true } as any,
      });
      expect(getByTestId("discharge-resident-card")).toBeTruthy();
    });
  });

  // ─── Make a Payment (guest only) ──────────────────────────────────────────
  describe("make a payment button", () => {
    it('renders the "Make a Payment" button for a guest user', () => {
      mockIsAdmin.mockReturnValue(false);
      const { getByTestId } = renderScreen();
      expect(getByTestId("make-payment-button")).toBeTruthy();
    });

    it('navigates to ResidentPayment when "Make a Payment" button is pressed', () => {
      mockIsAdmin.mockReturnValue(false);
      const { getByTestId } = renderScreen();
      fireEvent.press(getByTestId("make-payment-button"));
      expect(mockNavigation.navigate).toHaveBeenCalledWith("residentPayment");
    });

    it('does not render the "Make a Payment" button for admins', () => {
      mockIsAdmin.mockReturnValue(true);
      const { queryByTestId } = renderScreen();
      expect(queryByTestId("make-payment-button")).toBeNull();
    });
  });

  // D23/D24: a peer leader viewing their own resident record gets no staff
  // notes or staff document tools about themselves (the rules refuse them),
  // and their own read-only documents instead. The signed-in user is admin-1.
  describe("a peer leader's own record", () => {
    const ownRecord = { ...BASE_GUEST, userId: "admin-1" };
    afterEach(() => {
      mockMayViewHouseMoney = true;
    });

    it("hides Staff Notes and manage-Documents, and shows My Documents", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = false;
      const { queryByTestId, getByTestId } = renderScreen({ selectedGuest: ownRecord });
      expect(queryByTestId("staff-notes-section")).toBeNull();
      expect(queryByTestId("documents-card")).toBeNull();
      expect(getByTestId("my-documents-card")).toBeTruthy();
    });

    it("opens their own documents read-only", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = false;
      const { getByTestId } = renderScreen({ selectedGuest: ownRecord });
      fireEvent.press(getByTestId("my-documents-card"));
      expect(mockNavigation.navigate).toHaveBeenCalledWith(
        "documents",
        expect.objectContaining({ readOnly: true, title: "My Documents" }),
      );
    });

    it("keeps them for a peer leader on another resident's record", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = false;
      const { getByTestId } = renderScreen();
      expect(getByTestId("staff-notes-section")).toBeTruthy();
      expect(getByTestId("documents-card")).toBeTruthy();
    });

    it("keeps them for an owner or manager, own record or not", () => {
      mockIsAdmin.mockReturnValue(true);
      mockMayViewHouseMoney = true;
      const { getByTestId } = renderScreen({ selectedGuest: ownRecord });
      expect(getByTestId("staff-notes-section")).toBeTruthy();
      expect(getByTestId("documents-card")).toBeTruthy();
    });
  });

  // ─── My Documents (resident, own record) ──────────────────────────────────
  // Owner decision 2026-11-26: residents of an active house open their own
  // documents here, the same read-only list the limited view opens. The
  // store's signed-in user is "admin-1".
  describe("my documents (resident only)", () => {
    const OWN = { ...BASE_GUEST, userId: "admin-1" };

    it("shows a resident My Documents on their own record", () => {
      mockIsAdmin.mockReturnValue(false);
      const { getByTestId, queryByTestId } = renderScreen({ selectedGuest: OWN });
      expect(getByTestId("my-documents-card")).toBeTruthy();
      expect(queryByTestId("documents-card")).toBeNull();
    });

    it("opens their own documents, as the limited view does", () => {
      mockIsAdmin.mockReturnValue(false);
      const { getByTestId } = renderScreen({ selectedGuest: OWN });
      fireEvent.press(getByTestId("my-documents-card"));
      expect(mockNavigation.navigate).toHaveBeenCalledWith("documents", {
        houseId: "house-1",
        guestId: "guest-1",
        title: "My Documents",
      });
    });

    it("doesn't show it on a record that isn't theirs", () => {
      mockIsAdmin.mockReturnValue(false);
      const { queryByTestId } = renderScreen();
      expect(queryByTestId("my-documents-card")).toBeNull();
    });

    it("doesn't show it to staff, who keep their Documents card", () => {
      mockIsAdmin.mockReturnValue(true);
      const { getByTestId, queryByTestId } = renderScreen({ selectedGuest: OWN });
      expect(queryByTestId("my-documents-card")).toBeNull();
      expect(getByTestId("documents-card")).toBeTruthy();
    });
  });
});

describe("Rent reminder notification scheduling", () => {
  // The store's signed-in user is "admin-1".
  const OWN_GUEST = { ...BASE_GUEST, userId: "admin-1" };

  beforeEach(() => {
    mockScheduleRentReminder.mockClear();
    mockCancelRentReminder.mockClear();
  });

  it("schedules a rent reminder when guest has rentOwed > 0", () => {
    renderScreen({ selectedGuest: { ...OWN_GUEST, rentOwed: 5000 } });
    expect(mockScheduleRentReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: BASE_GUEST.id }),
      "weekly"
    );
  });

  // S9b: the reminder follows the house's rent cadence.
  it("schedules the reminder on a monthly house's cadence", () => {
    renderScreen({
      selectedGuest: { ...OWN_GUEST, rentOwed: 5000 },
      house: { ...BASE_HOUSE, rentFrequency: "monthly" },
    });
    expect(mockScheduleRentReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: BASE_GUEST.id }),
      "monthly"
    );
  });

  it.each(["weekly", "both"])(
    "keeps the weekly reminder for a house whose rentFrequency is %s",
    (rentFrequency) => {
      renderScreen({
        selectedGuest: { ...OWN_GUEST, rentOwed: 5000 },
        house: { ...BASE_HOUSE, rentFrequency },
      });
      expect(mockScheduleRentReminder).toHaveBeenCalledWith(
        expect.objectContaining({ id: BASE_GUEST.id }),
        "weekly"
      );
    }
  );

  // The guest often loads before the house: the first run reminds weekly, and
  // the cadence dependency must reschedule it once the monthly house arrives.
  it("reschedules on the monthly cadence when the house loads after the guest", () => {
    const guest = { ...OWN_GUEST, rentOwed: 5000 };
    const { rerender } = renderScreen({ selectedGuest: guest, house: null });
    expect(mockScheduleRentReminder).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: BASE_GUEST.id }),
      "weekly"
    );

    const store = buildStore({
      selectedGuest: guest,
      house: { ...BASE_HOUSE, rentFrequency: "monthly" },
    });
    rerender(
      <Provider store={store}>
        <QueryClientProvider client={buildQueryClient()}>
          <GuestHome navigation={mockNavigation} />
        </QueryClientProvider>
      </Provider>
    );

    expect(mockScheduleRentReminder).toHaveBeenCalledTimes(2);
    expect(mockScheduleRentReminder).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: BASE_GUEST.id }),
      "monthly"
    );
  });

  it("does not remind an operator viewing a resident who owes rent", () => {
    renderScreen({ selectedGuest: { ...BASE_GUEST, userId: "someone-else", rentOwed: 5000 } });
    expect(mockScheduleRentReminder).not.toHaveBeenCalled();
    expect(mockCancelRentReminder).not.toHaveBeenCalled();
  });

  it("does not schedule a reminder when rentOwed === 0", () => {
    renderScreen({ selectedGuest: { ...OWN_GUEST, rentOwed: 0 } });
    expect(mockScheduleRentReminder).not.toHaveBeenCalled();
  });

  // Spec 5.3: reminders now fire on Android too, so a balance settled outside
  // the app must not leave a reminder pending.
  it("cancels the reminder when rentOwed drops to 0", () => {
    const { rerender } = renderScreen({
      selectedGuest: { ...OWN_GUEST, rentOwed: 5000 },
    });
    expect(mockCancelRentReminder).not.toHaveBeenCalled();

    const store = buildStore({ selectedGuest: { ...OWN_GUEST, rentOwed: 0 } });
    rerender(
      <Provider store={store}>
        <QueryClientProvider client={buildQueryClient()}>
          <GuestHome navigation={mockNavigation} />
        </QueryClientProvider>
      </Provider>
    );

    expect(mockCancelRentReminder).toHaveBeenCalledTimes(1);
    expect(mockCancelRentReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: BASE_GUEST.id })
    );
  });

  it("does not cancel the reminder while rent is owed", () => {
    renderScreen({ selectedGuest: { ...OWN_GUEST, rentOwed: 5000 } });
    expect(mockCancelRentReminder).not.toHaveBeenCalled();
  });
});

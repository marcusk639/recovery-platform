module.exports = {
  preset: '@react-native/jest-preset',
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native|@react-navigation|react-redux|@reduxjs|@invertase|@stripe|immer))',
  ],
  setupFiles: ['./jest.setup.js'],
  testPathIgnorePatterns: [
    '<rootDir>/node_modules/',
    '<rootDir>/e2e/',
    // Shared setup imported by the membership specs, not a suite of its own.
    // It sits under __tests__ so tsconfig's existing exclude keeps covering it;
    // without this line Jest collects it and fails it for having no tests.
    '<rootDir>/src/store/slices/__tests__/membershipHarness\\.ts$',
    '<rootDir>/src/store/slices/__tests__/authHarness\\.ts$',
    '<rootDir>/src/store/slices/__tests__/sponsorshipHarness\\.ts$',
    '<rootDir>/src/store/slices/__tests__/firebaseFakeHarness\\.ts$',
    '<rootDir>/src/__tests__/groupOverviewHarness\\.tsx$',
    '<rootDir>/src/__tests__/createGroupHarness\\.tsx$',
    '<rootDir>/src/__tests__/createGroupQueries\\.ts$',
    '<rootDir>/src/__tests__/profileManagementHarness\\.tsx$',
    '<rootDir>/src/__tests__/profileManagementQueries\\.ts$',
    '<rootDir>/src/__tests__/groupScheduleHarness\\.tsx$',
    '<rootDir>/src/__tests__/groupSearchHarness\\.tsx$',
    '<rootDir>/src/__tests__/meetingScreenHarness\\.tsx$',
    '<rootDir>/src/__tests__/profileScreenHarness\\.tsx$',
    '<rootDir>/src/__tests__/profileScreenQueries\\.ts$',
    '<rootDir>/src/__tests__/groupTreasuryHarness\\.tsx$',
    '<rootDir>/src/__tests__/groupDonationHarness\\.tsx$',
    '<rootDir>/src/__tests__/groupChatHarness\\.tsx$',
    '<rootDir>/src/__tests__/groupAnnouncementsHarness\\.tsx$',
    '<rootDir>/src/store/slices/__tests__/firebaseFakeExtensions\\.ts$',
    '<rootDir>/src/__tests__/businessMeetingDetailHarness\\.tsx$',
    '<rootDir>/src/__tests__/businessMeetingDetailQueries\\.ts$',
    '<rootDir>/src/store/slices/__tests__/groupsSliceHarness\\.ts$',
  ],
  moduleNameMapper: {
    // Mock App.tsx to avoid loading the entire app in smoke tests
    '\\.\\./App': '<rootDir>/__mocks__/App.js',
  },
};

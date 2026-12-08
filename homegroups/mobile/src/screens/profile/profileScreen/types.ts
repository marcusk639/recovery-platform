import type {StackNavigationProp} from '@react-navigation/stack';

// The navigation param list for the Profile stack
export type ProfileStackParamList = {
  ProfileMain: undefined;
  ProfileManagement: undefined;
  SobrietyTracker: undefined;
  MySponsorships: undefined;
  GratitudeJournal: undefined;
  CheckInStreak: undefined;
  StepTracker: undefined;
  // V4.2: Content & Resources
  DailyReflection: {date?: string; dayOfYear?: number} | undefined;
  LiteratureIndex: undefined;
  SobrietyCalculator: {initialDate?: string} | undefined;
  // V4.3: My Recovery Journey
  MyRecoveryJourney: undefined;
};

export type ProfileScreenNavigationProp = StackNavigationProp<
  ProfileStackParamList,
  'ProfileMain'
>;

/** The routes the profile screen opens, all without params. */
export type ProfileRoute = Exclude<
  keyof ProfileStackParamList,
  'ProfileMain' | 'ProfileManagement'
>;

export type GoTo = (route: ProfileRoute) => void;

export type EditableSection = 'name' | 'phone' | 'sobriety';

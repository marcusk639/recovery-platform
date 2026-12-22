import type {Edge} from 'react-native-safe-area-context';

// SafeAreaView's insets are relative to the app-root SafeAreaProvider, not to
// the view itself, so a screen pads only the edges no navigator covers.

// A stack screen with a header, inside the tab navigator: the header clears the
// status bar and the tab bar clears the navigation bar or home indicator.
export const UNDER_HEADER_EDGES: readonly Edge[] = ['left', 'right'];

// A tab screen with no stack header: it clears the status bar itself.
export const TAB_ROOT_EDGES: readonly Edge[] = ['top', 'left', 'right'];

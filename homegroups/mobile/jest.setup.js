// Mock react-native-safe-area-context. The package's own official Jest mock
// (react-native-safe-area-context/jest/mock) calls jest.requireActual() on
// the real module internally, which pulls in its TurboModule spec
// (NativeSafeAreaContext) — that crashes under this project's RN 0.72 Jest
// setup because TurboModuleRegistry isn't available in this environment.
// A hand-rolled mock (matching the pattern used for every other native
// module in this file) avoids that native module code path entirely.
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const {View} = require('react-native');
  const MOCK_INSETS = {top: 0, right: 0, bottom: 0, left: 0};
  const MOCK_FRAME = {x: 0, y: 0, width: 320, height: 640};
  return {
    SafeAreaProvider: ({children}) =>
      React.createElement(React.Fragment, null, children),
    SafeAreaView: React.forwardRef((props, ref) =>
      React.createElement(View, {...props, ref}),
    ),
    SafeAreaInsetsContext: React.createContext(MOCK_INSETS),
    SafeAreaFrameContext: React.createContext(MOCK_FRAME),
    useSafeAreaInsets: () => MOCK_INSETS,
    useSafeAreaFrame: () => MOCK_FRAME,
    initialWindowMetrics: {insets: MOCK_INSETS, frame: MOCK_FRAME},
  };
});

// Mock all @react-navigation packages to avoid BackHandler and native navigation issues
const mockNavigator = () => {
  const React = require('react');
  const {View} = require('react-native');
  const Navigator = ({children}) => React.createElement(View, null, children);
  const Screen = ({component: Component, ...props}) =>
    Component
      ? React.createElement(Component, props)
      : React.createElement(View);
  Navigator.Screen = Screen;
  Navigator.Group = ({children}) =>
    React.createElement(React.Fragment, null, children);
  return {Navigator, Screen, Group: Navigator.Group};
};

jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    NavigationContainer: ({children}) =>
      React.createElement(React.Fragment, null, children),
    useNavigation: jest.fn(() => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      dispatch: jest.fn(),
      setOptions: jest.fn(),
    })),
    useRoute: jest.fn(() => ({params: {}, name: 'MockRoute'})),
    useFocusEffect: jest.fn(cb => cb()),
    useIsFocused: jest.fn(() => true),
    useNavigationState: jest.fn(() => null),
    CommonActions: {navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn()},
    StackActions: {push: jest.fn(), pop: jest.fn(), replace: jest.fn()},
    createNavigatorFactory: jest.fn(() => mockNavigator),
  };
});

jest.mock('@react-navigation/stack', () => ({
  createStackNavigator: mockNavigator,
  TransitionPresets: {},
  CardStyleInterpolators: {},
}));

jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: mockNavigator,
}));

jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: mockNavigator,
}));

// Mock @react-native-firebase packages (native modules not available in Jest).
// auth, firestore and functions also carry the modular functions, delegating to
// these namespaced mocks (__mocks__/firebase-modular/namespaced-packages.js).
jest.mock('@react-native-firebase/app', () => ({
  default: {
    app: jest.fn(() => ({})),
    apps: [],
  },
  // Modular default app (services/firebase/config passes it to initializeFirestore).
  getApp: jest.fn(() => ({name: '[DEFAULT]', options: {}})),
}));

jest.mock('@react-native-firebase/auth', () => {
  const mockAuth = {
    onAuthStateChanged: jest.fn(() => jest.fn()),
    signInWithEmailAndPassword: jest.fn(() =>
      Promise.resolve({user: {uid: 'test-uid'}}),
    ),
    signOut: jest.fn(() => Promise.resolve()),
    currentUser: null,
    createUserWithEmailAndPassword: jest.fn(() =>
      Promise.resolve({user: {uid: 'test-uid'}}),
    ),
    sendPasswordResetEmail: jest.fn(() => Promise.resolve()),
    signInWithCredential: jest.fn(() =>
      Promise.resolve({user: {uid: 'test-uid'}}),
    ),
  };
  return require('./__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  );
});

jest.mock('@react-native-firebase/firestore', () => {
  const mockCollection = jest.fn(() => ({
    doc: jest.fn(() => ({
      get: jest.fn(() => Promise.resolve({exists: () => false, data: () => null})),
      set: jest.fn(() => Promise.resolve()),
      update: jest.fn(() => Promise.resolve()),
      delete: jest.fn(() => Promise.resolve()),
      onSnapshot: jest.fn(() => jest.fn()),
      collection: jest.fn(),
    })),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    get: jest.fn(() => Promise.resolve({docs: [], empty: true})),
    onSnapshot: jest.fn(() => jest.fn()),
    add: jest.fn(() => Promise.resolve({id: 'mock-id'})),
  }));
  const mockFirestore = {
    collection: mockCollection,
    doc: jest.fn(() => ({
      get: jest.fn(() => Promise.resolve({exists: () => false, data: () => null})),
      set: jest.fn(() => Promise.resolve()),
      update: jest.fn(() => Promise.resolve()),
      delete: jest.fn(() => Promise.resolve()),
      onSnapshot: jest.fn(() => jest.fn()),
      collection: mockCollection,
    })),
    batch: jest.fn(() => ({
      set: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(() => Promise.resolve()),
    })),
    runTransaction: jest.fn(() => Promise.resolve()),
    settings: jest.fn(),
    Timestamp: {
      now: jest.fn(() => ({
        toDate: () => new Date(),
        toMillis: () => Date.now(),
      })),
      fromDate: jest.fn(d => ({toDate: () => d, toMillis: () => d.getTime()})),
    },
    FieldValue: {
      serverTimestamp: jest.fn(() => ({})),
      arrayUnion: jest.fn((...args) => args),
      arrayRemove: jest.fn((...args) => args),
      increment: jest.fn(n => n),
      delete: jest.fn(() => ({})),
    },
  };
  const fn = () => mockFirestore;
  fn.Timestamp = mockFirestore.Timestamp;
  fn.FieldValue = mockFirestore.FieldValue;
  return require('./__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    fn,
  );
});

jest.mock('@react-native-firebase/functions', () => {
  const mockFunctions = {
    httpsCallable: jest.fn(() => jest.fn(() => Promise.resolve({data: {}}))),
    useEmulator: jest.fn(),
  };
  return require('./__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => mockFunctions,
  );
});

jest.mock('@react-native-firebase/messaging', () => {
  const mockMessaging = {
    getToken: jest.fn(() => Promise.resolve('mock-fcm-token')),
    onMessage: jest.fn(() => jest.fn()),
    onNotificationOpenedApp: jest.fn(() => jest.fn()),
    getInitialNotification: jest.fn(() => Promise.resolve(null)),
    requestPermission: jest.fn(() => Promise.resolve(1)),
    hasPermission: jest.fn(() => Promise.resolve(1)),
    setBackgroundMessageHandler: jest.fn(),
    subscribeToTopic: jest.fn(() => Promise.resolve()),
    unsubscribeFromTopic: jest.fn(() => Promise.resolve()),
    AuthorizationStatus: {
      AUTHORIZED: 1,
      PROVISIONAL: 2,
      NOT_DETERMINED: -1,
      DENIED: 0,
    },
  };
  return require('./__mocks__/firebase-modular/namespaced-services').messagingPackage(
    () => mockMessaging,
  );
});

jest.mock('@react-native-firebase/storage', () => {
  const mockStorage = {
    ref: jest.fn(() => ({
      putFile: jest.fn(() => ({on: jest.fn(), then: jest.fn()})),
      getDownloadURL: jest.fn(() =>
        Promise.resolve('https://mock-url.com/file'),
      ),
      delete: jest.fn(() => Promise.resolve()),
    })),
  };
  return () => mockStorage;
});

jest.mock('@react-native-firebase/crashlytics', () => {
  const mockCrashlytics = {
    log: jest.fn(),
    recordError: jest.fn(),
    setUserId: jest.fn(() => Promise.resolve()),
    setAttribute: jest.fn(() => Promise.resolve()),
    setAttributes: jest.fn(() => Promise.resolve()),
    setCrashlyticsCollectionEnabled: jest.fn(() => Promise.resolve()),
    crash: jest.fn(),
  };
  return require('./__mocks__/firebase-modular/namespaced-services').crashlyticsPackage(
    () => mockCrashlytics,
  );
});

// Mock @react-native-async-storage/async-storage
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Mock @react-native-community/netinfo
jest.mock('@react-native-community/netinfo', () => ({
  default: {
    fetch: jest.fn(() =>
      Promise.resolve({isConnected: true, isInternetReachable: true}),
    ),
    addEventListener: jest.fn(() => jest.fn()),
  },
  addEventListener: jest.fn(() => jest.fn()),
  fetch: jest.fn(() =>
    Promise.resolve({isConnected: true, isInternetReachable: true}),
  ),
}));

// Mock @stripe/stripe-react-native
jest.mock('@stripe/stripe-react-native', () => ({
  StripeProvider: ({children}) => children,
  useStripe: jest.fn(() => ({
    initPaymentSheet: jest.fn(() => Promise.resolve({error: null})),
    presentPaymentSheet: jest.fn(() => Promise.resolve({error: null})),
    confirmPayment: jest.fn(() => Promise.resolve({error: null})),
  })),
  initStripe: jest.fn(() => Promise.resolve()),
}));

// Mock react-native-fast-image
jest.mock('react-native-fast-image', () => {
  const React = require('react');
  const {Image} = require('react-native');
  const FastImage = React.forwardRef((props, ref) =>
    React.createElement(Image, {...props, ref}),
  );
  // FastImage 10 removed resizeMode (objectFit replaces it) and added setDefaults.
  FastImage.setDefaults = jest.fn();
  FastImage.priority = {low: 'low', normal: 'normal', high: 'high'};
  FastImage.cacheControl = {
    immutable: 'immutable',
    web: 'web',
    cacheOnly: 'cacheOnly',
  };
  FastImage.preload = jest.fn();
  return FastImage;
});

// Mock react-native-flash-message
jest.mock('react-native-flash-message', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    default: () => React.createElement(View),
    showMessage: jest.fn(),
    hideMessage: jest.fn(),
  };
});

// Mock social auth packages
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(() => Promise.resolve(true)),
    signIn: jest.fn(() => Promise.resolve({idToken: 'mock-token'})),
    signOut: jest.fn(() => Promise.resolve()),
    isSignedIn: jest.fn(() => Promise.resolve(false)),
    getTokens: jest.fn(() =>
      Promise.resolve({accessToken: 'mock-access', idToken: 'mock-id'}),
    ),
  },
  statusCodes: {
    SIGN_IN_CANCELLED: 0,
    IN_PROGRESS: 1,
    PLAY_SERVICES_NOT_AVAILABLE: 2,
    SIGN_IN_REQUIRED: 3,
  },
}));

jest.mock('@invertase/react-native-apple-authentication', () => ({
  appleAuth: {
    performRequest: jest.fn(() =>
      Promise.resolve({identityToken: 'mock-token', nonce: 'mock-nonce'}),
    ),
    onCredentialRevoked: jest.fn(() => jest.fn()),
    isSupported: true,
    AppleAuthRequestOperation: {LOGIN: 0},
    AppleAuthRequestScope: {FULL_NAME: 0, EMAIL: 1},
  },
}));

// Mock react-native-webview
jest.mock('react-native-webview', () => {
  const React = require('react');
  const {View} = require('react-native');
  const WebView = React.forwardRef((props, ref) =>
    React.createElement(View, {...props, ref}),
  );
  return {WebView, default: WebView};
});

// Mock the clipboard. __esModule makes `import Clipboard from ...` resolve to
// `default`; without it Babel's interop hands back the wrapper object and
// Clipboard.setString is undefined.
jest.mock('@react-native-clipboard/clipboard', () => ({
  __esModule: true,
  default: {
    getString: jest.fn(() => Promise.resolve('')),
    setString: jest.fn(),
  },
}));

// Mock date/time picker packages
jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {default: props => React.createElement(View, props)};
});
jest.mock('react-native-modal-datetime-picker', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {default: props => React.createElement(View, props)};
});

// Mock geolocation and slider
jest.mock('@react-native-community/geolocation', () => ({
  default: {
    getCurrentPosition: jest.fn(),
    watchPosition: jest.fn(),
    clearWatch: jest.fn(),
  },
  getCurrentPosition: jest.fn(),
  watchPosition: jest.fn(),
  clearWatch: jest.fn(),
}));
jest.mock('@react-native-community/slider', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    default: React.forwardRef((props, ref) =>
      React.createElement(View, {...props, ref}),
    ),
  };
});

// Mock picker
jest.mock('@react-native-picker/picker', () => {
  const React = require('react');
  const {View} = require('react-native');
  const Picker = props => React.createElement(View, props);
  Picker.Item = props => React.createElement(View, props);
  return {Picker, default: Picker};
});

// Mock react-native-image-picker
jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(() => Promise.resolve({assets: []})),
  launchCamera: jest.fn(() => Promise.resolve({assets: []})),
  ImageLibraryOptions: {},
  CameraOptions: {},
}));

// Mock @react-native-documents/picker (replaced react-native-document-picker in the RN 0.88
// upgrade). errorCodes/isErrorWithCode are the library's real ones, as in regroup/mobile.
jest.mock('@react-native-documents/picker', () => {
  const path = require('path');
  const errors = jest.requireActual(
    path.join(
      path.dirname(
        require.resolve('@react-native-documents/picker/package.json'),
      ),
      'lib/module/errors.js',
    ),
  );
  return {
    pick: jest.fn(() =>
      Promise.resolve([
        {uri: 'mock://file.pdf', name: 'file.pdf', type: 'application/pdf'},
      ]),
    ),
    keepLocalCopy: jest.fn(({files}) =>
      Promise.resolve(
        files.map(f => ({
          status: 'success',
          sourceUri: f.uri,
          localUri: `file:///mock/caches/${f.fileName}`,
        })),
      ),
    ),
    types: {pdf: 'application/pdf', images: 'image/*', allFiles: '*/*'},
    errorCodes: errors.errorCodes,
    isErrorWithCode: errors.isErrorWithCode,
  };
});

// Mock react-native-maps
jest.mock('react-native-maps', () => {
  const React = require('react');
  const {View} = require('react-native');
  const MapView = React.forwardRef((props, ref) =>
    React.createElement(View, {...props, ref}),
  );
  MapView.Marker = props => React.createElement(View, props);
  MapView.Callout = props => React.createElement(View, props);
  return {default: MapView, Marker: MapView.Marker, Callout: MapView.Callout};
});

// Mock react-native-google-places-autocomplete
jest.mock('react-native-google-places-autocomplete', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    GooglePlacesAutocomplete: React.forwardRef((props, ref) =>
      React.createElement(View, {...props, ref}),
    ),
  };
});

// Mock react-native-permissions
jest.mock('react-native-permissions', () => ({
  PERMISSIONS: {
    IOS: {
      CAMERA: 'ios.permission.CAMERA',
      PHOTO_LIBRARY: 'ios.permission.PHOTO_LIBRARY',
    },
    ANDROID: {},
  },
  RESULTS: {
    GRANTED: 'granted',
    DENIED: 'denied',
    BLOCKED: 'blocked',
    UNAVAILABLE: 'unavailable',
  },
  check: jest.fn(() => Promise.resolve('granted')),
  request: jest.fn(() => Promise.resolve('granted')),
}));

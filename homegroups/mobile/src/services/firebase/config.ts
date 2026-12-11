import {getApp} from '@react-native-firebase/app';
import {
  CACHE_SIZE_UNLIMITED,
  initializeFirestore,
} from '@react-native-firebase/firestore';

// Configure Firestore settings on the default instance at module load
// (services/firebase/auth imports this module for the side effect).
// Note: In React Native Firebase, offline persistence is enabled by default
// We configure it explicitly here for clarity and to set unlimited cache size
initializeFirestore(getApp(), {
  ignoreUndefinedProperties: true,
  // Enable offline persistence with unlimited cache size
  // This ensures meeting info, group data, and messages are available offline
  cacheSizeBytes: CACHE_SIZE_UNLIMITED,
});

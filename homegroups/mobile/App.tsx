import React, {useEffect, useRef, useCallback, useState} from 'react';
import {
  NavigationContainer,
  LinkingOptions,
  NavigationContainerRef,
} from '@react-navigation/native';
import {Provider} from 'react-redux';
import store, {useAppDispatch} from './src/store';
import {
  checkAuthState,
  selectIsAuthenticated,
  setUser,
  fetchUserData,
  updateFcmToken,
} from './src/store/slices/authSlice';
import AppNavigator from './src/navigation/AppNavigator';
import {Linking, Alert, Text, Platform, StatusBar} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {User, getAuth, onAuthStateChanged} from '@react-native-firebase/auth';
import type {AuthUser} from './src/types/firebaseAuth';
import {
  getCrashlytics,
  log,
  setAttributes,
  setCrashlyticsCollectionEnabled,
  setUserId,
} from '@react-native-firebase/crashlytics';
import {RootStackParamList} from './src/types/navigation';
import {initStripe, StripeProvider} from '@stripe/stripe-react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {NAVIGATION_CONTAINER_PROPS} from './src/navigation/containerProps';
import NetInfo from '@react-native-community/netinfo';
import {parseDeepLinkUrl} from './src/utils/url';
import {
  NotificationService,
  NotificationHandler,
} from './src/services/notifications';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {configureFastImage} from './src/config/fastImageDefaults';
import {registerDevMenuItems} from './src/utils/devMenu';

configureFastImage();

const rootStyle = {flex: 1} as const;

// Suppress all in-app LogBox toasts. They are dev-only, but in a debug build they stack up at
// the bottom of the screen and overlap the bottom tab bar, intercepting taps meant for the tabs
// (breaks E2E tab navigation, e.g. reaching the Profile tab to sign out). No production effect.
require('react-native').LogBox.ignoreAllLogs();

// Define the structure of expected deep link params - Simplified
type LinkingParams = RootStackParamList & {
  // Define only the routes handled by custom logic or needing specific paths
  JoinGroupFlow: {code: string};
  // Let React Navigation infer types for Main/Home/GroupOverview etc.
};

const linking: LinkingOptions<LinkingParams> = {
  prefixes: ['homegroups-app://', 'https://homegroups-app.com'],
  config: {
    screens: {
      JoinGroupFlow: 'join',
      Main: {
        screens: {
          Home: {
            screens: {
              GroupOverview: {
                path: 'group-overview',
                parse: {
                  groupId: (groupId: string) => {
                    return groupId;
                  },
                },
                stringify: {
                  groupId: (groupId: string) => {
                    return groupId;
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  async getInitialURL() {
    const url = await Linking.getInitialURL();
    console.log('Initial URL:', url);
    return url;
  },
  subscribe(listener) {
    const subscription = Linking.addEventListener('url', ({url}) => {
      console.log('Deep link URL received:', url);
      listener(url);
    });

    // Also listen for universal links
    const universalLinkSubscription = Linking.addEventListener(
      'url',
      ({url}) => {
        console.log('Universal link received:', url);
        if (url.startsWith('https://homegroups-app.com')) {
          listener(url);
        }
      },
    );

    return () => {
      subscription.remove();
      universalLinkSubscription.remove();
    };
  },
};

// NEW: Create a component for the main app content
const AppContent: React.FC = () => {
  const navigationRef = useRef<NavigationContainerRef<LinkingParams>>(null);
  const dispatch = useAppDispatch();
  const [isNavigationReady, setIsNavigationReady] = useState(false);

  // Called when NavigationContainer is ready
  const onNavigationReady = useCallback(() => {
    setIsNavigationReady(true);
    if (navigationRef.current) {
      NotificationHandler.setNavigationRef(navigationRef.current);
    }
    registerDevMenuItems(() => navigationRef.current);
  }, []);

  // --- Set up notification handlers (once navigation is ready) ---
  useEffect(() => {
    if (!isNavigationReady) return;

    // Set up foreground notification handler
    const unsubscribeForeground = NotificationHandler.setupForegroundHandler();

    // Set up notification opened handler (background state)
    const unsubscribeOpened =
      NotificationHandler.setupNotificationOpenedHandler();

    // Check if app was opened from a notification (quit state)
    NotificationHandler.checkInitialNotification();

    return () => {
      unsubscribeForeground();
      unsubscribeOpened();
      NotificationHandler.cleanup();
    };
  }, [isNavigationReady]);

  // --- Authentication and Notification Initialization ---
  useEffect(() => {
    // Auth Listener
    const unsubscribeAuth = onAuthStateChanged(
      getAuth(),
      async (authUser: User | null) => {
        // Type-only: getAuth() is the default instance, so this is the same
        // native User object the store always held.
        const user = authUser as AuthUser | null;
        dispatch(setUser(user)); // Update user in Redux store
        if (user) {
          await dispatch(fetchUserData(user.uid)); // Fetch user data

          // Initialize notification service after user is authenticated
          await NotificationService.initialize();
        } else {
          // User signed out - clean up notification service
          NotificationService.cleanup();
        }
      },
    );

    // Clean up listeners on unmount
    return () => {
      unsubscribeAuth();
      NotificationService.cleanup();
    };
  }, [dispatch]);

  // --- Deep Link Handling Logic ---
  const handleDeepLink = useCallback(
    async (url: string | null) => {
      if (!url) return;
      console.log('Handling deep link:', url);

      try {
        const {path, params} = parseDeepLinkUrl(url);

        // Handle Stripe redirect
        if (path === 'stripe-redirect') {
          const status = params['redirect_status'];
          if (status === 'succeeded') {
            console.log('Stripe payment completed successfully');
            // The payment sheet will handle the success state
            return;
          } else {
            console.log('Stripe payment failed or was cancelled');
            return;
          }
        }

        // Handle subscription payment results from WebView
        if (path === 'payment-success') {
          const subscriptionId = params['subscriptionId'];
          const groupId = params['groupId'];
          console.log('Subscription payment successful:', subscriptionId);

          // Show success alert
          setTimeout(() => {
            Alert.alert(
              '🎉 Subscription Active!',
              'You are now an admin of this group.',
              [
                {
                  text: 'View Group',
                  onPress: () => {
                    if (groupId && navigationRef.current) {
                      navigationRef.current.navigate('Main', {
                        screen: 'Home',
                        params: {
                          screen: 'GroupOverview',
                          params: {groupId, groupName: 'Group'},
                        },
                      });
                    }
                  },
                },
              ],
            );
          }, 300);
          return;
        }

        if (path === 'payment-cancelled') {
          const groupId = params['groupId'];
          console.log('Subscription payment cancelled');
          // Navigate back to group overview
          if (groupId && navigationRef.current) {
            navigationRef.current.navigate('Main', {
              screen: 'Home',
              params: {
                screen: 'GroupOverview',
                params: {groupId, groupName: 'Group'},
              },
            });
          }
          return;
        }

        if (path === 'payment-error') {
          const error = params['error'];
          const groupId = params['groupId'];
          console.log('Subscription payment error:', error);
          setTimeout(() => {
            Alert.alert(
              'Payment Failed',
              decodeURIComponent(error || 'An error occurred during payment.'),
              [
                {
                  text: 'OK',
                  onPress: () => {
                    if (groupId && navigationRef.current) {
                      navigationRef.current.navigate('Main', {
                        screen: 'Home',
                        params: {
                          screen: 'GroupOverview',
                          params: {groupId, groupName: 'Group'},
                        },
                      });
                    }
                  },
                },
              ],
            );
          }, 300);
          return;
        }

        // Handle group overview
        if (path === 'group-overview') {
          const groupId = params['groupId'];
          const stripeStatus = params['stripeStatus'];

          // Show success toast if returning from Stripe setup
          if (stripeStatus === 'return') {
            setTimeout(() => {
              Alert.alert(
                '🎉 Donations Enabled!',
                'Your group can now accept donations from members.',
                [{text: 'Great!', style: 'default'}],
              );
            }, 500);
          } else if (stripeStatus === 'refresh') {
            setTimeout(() => {
              Alert.alert(
                'Setup Incomplete',
                'Please complete the donation setup to start accepting donations.',
                [{text: 'OK', style: 'default'}],
              );
            }, 500);
          }

          if (groupId) {
            console.log('Navigating to group:', groupId);
            if (navigationRef.current) {
              navigationRef.current.navigate('Main', {
                screen: 'Home',
                params: {
                  screen: 'GroupOverview',
                  params: {groupId, groupName: 'Group'},
                },
              });
            }
          }
          return;
        }

        // Handle group join flow
        if (path === 'join') {
          const code = params['code'];
          if (code) {
            console.log('Extracted invite code:', code);
            const state = store.getState();
            if (!state.auth.isAuthenticated || !state.auth.user) {
              Alert.alert(
                'Please Sign In',
                'You need to be signed in to join a group.',
                [
                  {
                    text: 'OK',
                    onPress: () =>
                      navigationRef.current?.navigate('Auth' as any),
                  },
                ],
              );
              return;
            }
            try {
              console.log(`Calling joinGroupByInviteCode with code: ${code}`);
              const joinGroupFunction = httpsCallable(
                getFunctions(),
                'joinGroupByInviteCode',
              );
              const result = await joinGroupFunction({code});
              const {success, groupId, message} = result.data as {
                success: boolean;
                groupId: string;
                message: string;
              };

              if (success && groupId) {
                console.log(`Successfully joined group ${groupId}`);
                if (navigationRef.current) {
                  navigationRef.current.navigate('Main', {
                    screen: 'Home',
                    params: {
                      screen: 'GroupOverview',
                      params: {groupId: groupId, groupName: 'Group'},
                    },
                  });
                }
              } else {
                console.error('Failed to join group:', message);
                Alert.alert(
                  'Join Failed',
                  message || 'Could not join the group using this code.',
                );
              }
            } catch (error: any) {
              console.error('Error calling joinGroupByInviteCode:', error);
              Alert.alert(
                'Error',
                error.message ||
                  'An error occurred while trying to join the group.',
              );
            }
          }
          return;
        }
      } catch (e) {
        console.error('Error handling deep link:', url, e);
      }
    },
    [dispatch],
  );

  // Initial URL Handling
  useEffect(() => {
    Linking.getInitialURL().then(url => handleDeepLink(url ?? null));
  }, [handleDeepLink]);

  // Subsequent URL Handling
  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({url}) => {
      handleDeepLink(url);
    });
    return () => subscription.remove();
  }, [handleDeepLink]);

  // Render the Navigation Container inside AppContent
  return (
    <NavigationContainer
      {...NAVIGATION_CONTAINER_PROPS}
      ref={navigationRef}
      linking={linking}
      onReady={onNavigationReady}
      fallback={<Text>Loading...</Text>}>
      <AppNavigator />
    </NavigationContainer>
  );
};

// Root App component wraps everything in Providers
const App = () => {
  const [isOffline, setIsOffline] = useState(false);

  // Initialize Crashlytics
  useEffect(() => {
    const initCrashlytics = async () => {
      try {
        // Enable Crashlytics collection (can be disabled for debugging)
        await setCrashlyticsCollectionEnabled(getCrashlytics(), true);

        // Log app start
        log(getCrashlytics(), 'App started');

        console.log('Crashlytics initialized successfully');
      } catch (error) {
        console.error('Failed to initialize Crashlytics:', error);
      }
    };

    initCrashlytics();
  }, []);

  // Set user identifier for crash reports when authenticated
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(getAuth(), async user => {
      if (user) {
        try {
          // Set user identifier for crash reports (helps identify affected users)
          await setUserId(getCrashlytics(), user.uid);

          // Set custom attributes for better crash context. Do NOT send email
          // (PII) to Crashlytics — setUserId(uid) above already correlates
          // crashes to a user without exposing personal data.
          await setAttributes(getCrashlytics(), {
            signInMethod: user.providerData[0]?.providerId || 'unknown',
          });

          log(getCrashlytics(), `User signed in: ${user.uid}`);
        } catch (error) {
          console.error('Failed to set Crashlytics user:', error);
        }
      } else {
        // Clear user data on sign out
        try {
          await setUserId(getCrashlytics(), '');
          log(getCrashlytics(), 'User signed out');
        } catch (error) {
          console.error('Failed to clear Crashlytics user:', error);
        }
      }
    });

    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      if (!state.isConnected) {
        setIsOffline(true);
      } else {
        setIsOffline(false);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (isOffline) {
      Alert.alert(
        'No internet connection',
        'Please check your connection and try again.',
      );
    }
  }, [isOffline]);

  // Guard the Stripe publishable key: react-native-dotenv inlines process.env.X only when a
  // .env is present at bundle time. On any build without .env (CI, Maestro Cloud, a fresh clone)
  // it is `undefined`, and stripe-react-native's native initialise force-casts it (`as! String`),
  // crashing the app at launch (SIGTRAP). Skip init and pass a safe empty string when absent —
  // payments are then unavailable, but the app boots.
  const stripePublishableKey = process.env.STRIPE_TEST_PUBLISHABLE_KEY ?? '';
  useEffect(() => {
    if (stripePublishableKey) {
      initStripe({publishableKey: stripePublishableKey});
    } else {
      console.warn(
        'STRIPE_TEST_PUBLISHABLE_KEY is not set (no .env); Stripe is disabled and payment flows will not work.',
      );
    }
  }, [stripePublishableKey]);
  return (
    <GestureHandlerRootView style={rootStyle}>
      <SafeAreaProvider>
        {/* Root default for every screen: under Android edge-to-edge the status
            bar is transparent over light screens. */}
        <StatusBar barStyle="dark-content" />
        <Provider store={store}>
          <StripeProvider
            publishableKey={stripePublishableKey}
            // merchantIdentifier="merchant.com.your-app-identifier" // Required for Apple Pay
            // urlScheme="your-url-scheme" // Required for some payment methods
          >
            <AppContent />
          </StripeProvider>
        </Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
};

export default App;

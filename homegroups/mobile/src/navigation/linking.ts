import {Linking} from 'react-native';
import type {LinkingOptions} from '@react-navigation/native';
import type {RootStackParamList} from '../types/navigation';

// Define the structure of expected deep link params - Simplified
export type LinkingParams = RootStackParamList & {
  // Define only the routes handled by custom logic or needing specific paths
  JoinGroupFlow: {code: string};
  // Let React Navigation infer types for Main/Home/GroupOverview etc.
};

export const linking: LinkingOptions<LinkingParams> = {
  prefixes: ['homegroups-app://', 'https://homegroups-app.com'],
  config: {
    screens: {
      JoinGroupFlow: 'join',
      Main: {
        screens: {
          Home: {
            // Matches GroupStackNavigator. Without it a link builds a Home
            // stack of the overview alone (no Back to the group list), and
            // React Navigation 7 keeps that one-route stack on cold start.
            initialRouteName: 'GroupsList',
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

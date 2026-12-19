import {PermissionsAndroid, Platform} from 'react-native';
import {logger} from '../../../utils/logger';

/** Android asks at runtime; iOS prompts on the first fix, so it is granted here. */
export async function requestLocationPermission(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Location Permission',
          message:
            'Homegroups needs access to your location to find meetings near you.',
          buttonPositive: 'OK',
        },
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    }
    return true;
  } catch (error) {
    logger.error('Requesting location permission', error);
    return false;
  }
}

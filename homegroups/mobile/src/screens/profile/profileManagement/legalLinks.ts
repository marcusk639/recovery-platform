import {Alert, Linking} from 'react-native';
import {logger} from '../../../utils/logger';

/** Opens a policy page, or alerts its address when that is not possible. */
export async function openLegalUrl(url: string, title: string) {
  try {
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
    } else {
      Alert.alert('Error', `Unable to open ${title}. Please visit ${url}`);
    }
  } catch (error) {
    logger.error('Opening legal page', error);
    Alert.alert('Error', `Unable to open ${title}. Please try again.`);
  }
}

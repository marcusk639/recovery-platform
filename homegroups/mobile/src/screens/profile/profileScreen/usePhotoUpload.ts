import {useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {
  getDownloadURL,
  getStorage,
  putFile,
  ref,
} from '@react-native-firebase/storage';
import {launchImageLibrary} from 'react-native-image-picker';
import {useAppDispatch} from '../../../store';
import {updateUserPhoto} from '../../../store/slices/authSlice';
import {logger} from '../../../utils/logger';

/**
 * Picks a photo from the library, uploads it to the user's storage folder and
 * saves its download URL on the user document.
 */
export function usePhotoUpload() {
  const dispatch = useAppDispatch();
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);

  const uploadPhoto = async (uri: string) => {
    try {
      setUploadingPhoto(true);
      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        throw new Error('No authenticated user');
      }
      const storageRef = ref(
        getStorage(),
        `users/${currentUser.uid}/images/profileImage`,
      );
      await putFile(storageRef, uri);
      const downloadUrl = await getDownloadURL(storageRef);
      await dispatch(updateUserPhoto(downloadUrl)).unwrap();
    } catch (error) {
      logger.error('Uploading profile photo', error);
      Alert.alert('Error', 'Failed to upload photo. Please try again.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const choosePhoto = async () => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: 500,
        maxHeight: 500,
        includeBase64: false,
      });
      if (result.didCancel || !result.assets || result.assets.length === 0) {
        return;
      }
      const selectedImage = result.assets[0];
      if (!selectedImage.uri) {
        throw new Error('No image URI found');
      }
      await uploadPhoto(selectedImage.uri);
    } catch (error) {
      logger.error('Selecting profile photo', error);
      Alert.alert('Error', 'Failed to select image. Please try again.');
    }
  };

  return {uploadingPhoto, choosePhoto};
}

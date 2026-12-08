import {useCallback, useState} from 'react';
import {useNavigation} from '@react-navigation/native';

const RETURN_DELAY_MS = 2000;

/** The thank-you state, which leaves the screen after two seconds. */
export function useDonationSuccess() {
  const navigation = useNavigation();
  const [successAmount, setSuccessAmount] = useState<string | null>(null);

  const finish = useCallback(
    (shownAmount: string) => {
      setSuccessAmount(shownAmount);
      setTimeout(() => {
        navigation.goBack();
      }, RETURN_DELAY_MS);
    },
    [navigation],
  );

  return {successAmount, finish};
}

import {useState} from 'react';
import {EMPTY_GROUP_LOCATION, type GroupLocationForm} from './createGroupRules';
import {groupLocationFromPlace, type PickedPlace} from './locationRules';

/** Step 3 state: the optional custom group location and the referral code. */
export function useGroupLocationForm() {
  const [useCustomGroupLocation, setUseCustomGroupLocation] =
    useState<boolean>(false);
  const [groupLocation, setGroupLocation] =
    useState<GroupLocationForm>(EMPTY_GROUP_LOCATION);
  const [referralCode, setReferralCode] = useState<string>('');

  return {
    useCustomGroupLocation,
    setUseCustomGroupLocation,
    groupLocation,
    setLocationName: (text: string) =>
      setGroupLocation({...groupLocation, locationName: text}),
    selectGroupPlace: (place: PickedPlace) =>
      setGroupLocation(groupLocationFromPlace(groupLocation, place)),
    referralCode,
    setReferralCode: (text: string) => setReferralCode(text.toUpperCase()),
  };
}

export type GroupLocationState = ReturnType<typeof useGroupLocationForm>;

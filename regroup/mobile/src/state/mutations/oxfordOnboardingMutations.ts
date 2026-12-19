import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from '@react-native-firebase/firestore';
import { firestore } from '../../../firebase-setup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { OfficerRole } from '../../entities/oxford/Officer';
import { houseKeys } from '../queries/houseQueries';

interface OnboardingOfficer {
  role: OfficerRole;
  name: string;
}

export interface OxfordOnboardingPayload {
  houseId: string;
  officers: OnboardingOfficer[];
  firstMeeting: { scheduledDate: string };
  eesMonthlyAmount: number;
}

async function completeOxfordOnboarding(
  payload: OxfordOnboardingPayload,
): Promise<void> {
  const { houseId, officers, firstMeeting, eesMonthlyAmount } = payload;
  const batch = writeBatch(firestore);

  // All Oxford data lives under houses/{houseId}/... subcollections — the
  // Firestore security rules at firebase/firestore.rules only protect these
  // subcollection paths. Writing to flat top-level collections (the prior
  // implementation) is rejected by rules and the data is invisible to every
  // read path in src/services/oxford/. See .full-review/01-quality-architecture.md [A1].
  const houseRef = doc(collection(firestore, 'houses'), houseId);

  // Deterministic doc ID (the role): each house has exactly one seat per role
  // (D27, officers/{role}). A missing seat is created with its name; an
  // existing one only takes the new name, so a re-run never wipes a holder a
  // manager assigned (userId, guestId, term).
  const seatRefs = officers.map(officer => doc(collection(houseRef, 'officers'), officer.role));
  const existing = await Promise.all(seatRefs.map(ref => getDoc(ref)));
  officers.forEach((officer, i) => {
    if (existing[i].exists()) {
      batch.update(seatRefs[i], { name: officer.name });
      return;
    }
    batch.set(seatRefs[i], {
      role: officer.role,
      name: officer.name,
      houseId,
      isActive: true,
      createdAt: serverTimestamp(),
    });
  });

  // Deterministic ID 'onboarding' so re-running onboarding overwrites the
  // same meeting doc rather than creating duplicates.
  const meetingRef = doc(collection(houseRef, 'business-meetings'), 'onboarding');
  batch.set(meetingRef, {
    houseId,
    scheduledDate: firstMeeting.scheduledDate,
    agenda: [],
    attendees: [],
    quorumMet: false,
    createdBy: 'onboarding',
    createdAt: serverTimestamp(),
  });

  batch.update(houseRef, {
    eesMonthlyAmount,
    oxfordOnboardingComplete: true,
  });

  await batch.commit();
}

export function useCompleteOxfordOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: completeOxfordOnboarding,
    onSuccess: (_data, variables) => {
      // The dashboard opens as soon as this resolves, before a refetch can land,
      // and a stale "not onboarded" house sends it straight back to the wizard.
      queryClient.setQueryData(
        houseKeys.detail(variables.houseId),
        (house: object | undefined) =>
          house && { ...house, oxfordOnboardingComplete: true },
      );
      queryClient.invalidateQueries({ queryKey: houseKeys.details() });
      queryClient.invalidateQueries({
        queryKey: ['officers', variables.houseId],
      });
      queryClient.invalidateQueries({
        queryKey: ['business-meetings', variables.houseId],
      });
    },
  });
}

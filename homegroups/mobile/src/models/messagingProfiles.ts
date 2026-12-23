import {getFunctions, httpsCallable} from '@react-native-firebase/functions';

/** What direct messages may know about another member (getMessagingProfiles). */
export interface MessagingProfile {
  userId: string;
  displayName: string | null;
  photoUrl: string | null;
  acceptsDirectMessages: boolean;
}

// The callable's input limit.
const MAX_USERS_PER_CALL = 50;

/**
 * Name, photo and DM consent for each of `userIds` who shares a group with the
 * signed-in user. users/{uid} is readable only by its owner, so these come from
 * the getMessagingProfiles callable; anyone it leaves out has no entry.
 */
export async function getMessagingProfiles(
  userIds: string[],
): Promise<Map<string, MessagingProfile>> {
  const profiles = new Map<string, MessagingProfile>();
  const unique = [...new Set(userIds)];
  const call = httpsCallable<
    {userIds: string[]},
    {profiles?: MessagingProfile[]}
  >(getFunctions(), 'getMessagingProfiles');

  for (let i = 0; i < unique.length; i += MAX_USERS_PER_CALL) {
    const response = await call({
      userIds: unique.slice(i, i + MAX_USERS_PER_CALL),
    });
    for (const profile of response.data?.profiles ?? []) {
      profiles.set(profile.userId, profile);
    }
  }
  return profiles;
}

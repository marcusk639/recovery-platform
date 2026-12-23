import {
  createSlice,
  createAsyncThunk,
  createEntityAdapter,
  createSelector,
} from '@reduxjs/toolkit';
import {addUserScopeReset} from '../userScope';
import {MemberModel} from '../../models/MemberModel';
import {SponsorshipModel} from '../../models/SponsorshipModel';
import {SponsorshipRequestModel} from '../../models/SponsorshipRequestModel';
import {SponsorChatModel} from '../../models/SponsorChatModel';
import {
  Sponsorship,
  SponsorshipAnalytics,
  SponsorChatMessage,
} from '../../types/sponsorship';
import {RootState} from '../types';
import {Timestamp} from '../../types/schema';
import type {FieldValue} from '@react-native-firebase/firestore';
import {getAuth} from '@react-native-firebase/auth';
import {extractError} from '../thunkHelpers';

// Define proper entity types
export interface SponsorshipEntity {
  id: string;
  groupId: string;
  sponsorId: string;
  sponseeId: string;
  sponsorName: string;
  sponseeName: string;
  startDate: string;
  endDate: string | null;
  status: 'active' | 'ended' | 'pending';
  createdAt: string;
  updatedAt: string;
}

export interface SponsorEntity {
  id: string;
  displayName: string;
  sobrietyDate: string;
  requirements: string[];
  bio: string;
}

export interface SponsorshipRequestEntity {
  id: string;
  sponseeId: string;
  sponseeName: string;
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Timestamp;
}

// Create entity adapters for better performance
const sponsorshipsAdapter = createEntityAdapter({
  selectId: (sponsorship: SponsorshipEntity) => sponsorship.id,
  sortComparer: (a, b) =>
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
});

const sponsorsAdapter = createEntityAdapter({
  selectId: (sponsor: SponsorEntity) => sponsor.id,
  sortComparer: (a, b) => a.displayName.localeCompare(b.displayName),
});

const sponsorshipRequestsAdapter = createEntityAdapter({
  selectId: (request: SponsorshipRequestEntity) => request.id,
  sortComparer: (a, b) =>
    b.createdAt.toDate().getTime() - a.createdAt.toDate().getTime(),
});

// Update state interface
export interface SponsorshipState {
  sponsorships: ReturnType<typeof sponsorshipsAdapter.getInitialState>;
  analytics: SponsorshipAnalytics | null;
  chatMessages: Record<string, SponsorChatMessage[]>;
  loading: boolean;
  error: string | null;
  sponsors: ReturnType<typeof sponsorsAdapter.getInitialState>;
  sponsorshipRequests: ReturnType<
    typeof sponsorshipRequestsAdapter.getInitialState
  >;
  groupSponsors: Record<string, string[]>;
  /** Maintained by addUserScopeReset; see store/userScope.ts. */
  loadedForUserId: string | null;
}

const initialState: SponsorshipState = {
  sponsorships: sponsorshipsAdapter.getInitialState(),
  analytics: null,
  chatMessages: {},
  loading: false,
  error: null,
  sponsors: sponsorsAdapter.getInitialState(),
  sponsorshipRequests: sponsorshipRequestsAdapter.getInitialState(),
  groupSponsors: {},
  loadedForUserId: null,
};

const convertToSponsorshipEntity = (
  sponsorship: Sponsorship,
): SponsorshipEntity => ({
  id: sponsorship.id,
  groupId: sponsorship.groupId,
  sponsorId: sponsorship.sponsorId,
  sponseeId: sponsorship.sponseeId,
  sponsorName: sponsorship.sponsorName,
  sponseeName: sponsorship.sponseeName,
  startDate: sponsorship.startDate.toISOString(),
  endDate: sponsorship.endDate?.toISOString() || null,
  status:
    sponsorship.status === 'completed'
      ? 'ended'
      : sponsorship.status === 'terminated'
        ? 'ended'
        : sponsorship.status,
  createdAt: sponsorship.createdAt.toISOString(),
  updatedAt: sponsorship.updatedAt.toISOString(),
});

export const fetchGroupSponsorships = createAsyncThunk<
  Sponsorship[],
  string,
  {rejectValue: string}
>('sponsorship/fetchGroupSponsorships', async (groupId, {rejectWithValue}) => {
  try {
    // Only the signed-in user's own sponsorships: the rules deny the rest.
    // The model also converts Timestamps to Dates, which the fulfilled
    // reducer's toISOString() calls need.
    return await SponsorshipModel.getGroupSponsorships(groupId);
  } catch (error: unknown) {
    return rejectWithValue(extractError(error, 'Failed to fetch sponsorships'));
  }
});

export const fetchSponsorshipAnalytics = createAsyncThunk<
  SponsorshipAnalytics,
  string,
  {rejectValue: string}
>('sponsorship/fetchAnalytics', async (groupId, {rejectWithValue}) => {
  try {
    // From the getGroupSponsorshipAnalytics callable: the rules deny the
    // client the group-wide sponsorship reads these aggregates need.
    return await SponsorshipModel.getSponsorshipAnalytics(groupId);
  } catch (error: unknown) {
    return rejectWithValue(extractError(error, 'Failed to fetch analytics'));
  }
});

export const createNewSponsorship = createAsyncThunk<
  string,
  {
    groupId: string;
    sponsorId: string;
    sponseeId: string;
  },
  {rejectValue: string}
>(
  'sponsorship/create',
  async ({groupId, sponsorId, sponseeId}, {rejectWithValue}) => {
    try {
      return await SponsorshipModel.createSponsorship(
        groupId,
        sponsorId,
        sponseeId,
      );
    } catch (error: unknown) {
      return rejectWithValue(
        extractError(error, 'Failed to create sponsorship'),
      );
    }
  },
);

export const updateSponsorshipStatus = createAsyncThunk(
  'sponsorship/updateStatus',
  async ({
    sponsorshipId,
    status,
  }: {
    groupId: string;
    sponsorshipId: string;
    status: 'active' | 'completed' | 'terminated';
  }) => {
    await SponsorshipModel.updateSponsorshipStatus(sponsorshipId, status);
    return {sponsorshipId, status};
  },
);

export const fetchSponsorChatMessages = createAsyncThunk(
  'sponsorship/fetchChatMessages',
  async ({
    sponsorId,
    sponseeId,
  }: {
    groupId: string;
    sponsorId: string;
    sponseeId: string;
  }) => {
    const messages = await SponsorChatModel.getMessages(sponsorId, sponseeId);
    return {sponsorId, sponseeId, messages};
  },
);

export const sendSponsorChatMessage = createAsyncThunk(
  'sponsorship/sendChatMessage',
  async ({
    sponsorId,
    sponseeId,
    message,
    senderId,
  }: {
    groupId: string;
    sponsorId: string;
    sponseeId: string;
    message: string;
    senderId: string;
  }) => {
    await SponsorChatModel.sendMessage(sponsorId, sponseeId, message, senderId);
    return {sponsorId, sponseeId, message, senderId};
  },
);

export const fetchGroupSponsors = createAsyncThunk<
  SponsorEntity[],
  string,
  {rejectValue: string}
>('sponsorship/fetchGroupSponsors', async (groupId, {rejectWithValue}) => {
  try {
    const members = await MemberModel.getGroupMembers(groupId);
    return members
      .filter(member => member.sponsorSettings?.isAvailable)
      .map(member => ({
        id: member.id,
        displayName: member.name,
        sobrietyDate: member.sobrietyDate || '',
        requirements: member.sponsorSettings?.requirements || [],
        bio: member.sponsorSettings?.bio || '',
      }));
  } catch (error: unknown) {
    return rejectWithValue(extractError(error, 'Failed to fetch sponsors'));
  }
});

export const requestSponsorship = createAsyncThunk<
  {
    groupId: string;
    sponsorId: string;
    request: {
      id: string;
      sponsorId: string;
      sponseeId: string;
      sponseeName: string;
      message: string;
      status: string;
      createdAt: Timestamp;
    };
  },
  {
    groupId: string;
    sponsorId: string;
    message: string;
  },
  {rejectValue: string}
>(
  'sponsorship/request',
  async ({groupId, sponsorId, message}, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) return rejectWithValue('User not authenticated');

      const {hasActiveSponsorship, hasPendingRequest} =
        await SponsorshipRequestModel.getSponseeStanding(
          groupId,
          currentUser.uid,
        );

      if (hasActiveSponsorship) {
        return rejectWithValue('You already have an active sponsor');
      }

      if (hasPendingRequest) {
        return rejectWithValue(
          'You already have a pending sponsorship request',
        );
      }

      const request = await SponsorshipRequestModel.createSponsorshipRequest(
        groupId,
        {
          sponsorId, // Include the target sponsor's ID
          sponseeId: currentUser.uid,
          sponseeName: currentUser.displayName || 'Anonymous',
          message,
        },
      );
      if (!request) return rejectWithValue('Failed to create request');

      return {groupId, sponsorId, request};
    } catch (error: unknown) {
      return rejectWithValue(
        extractError(error, 'Failed to request sponsorship'),
      );
    }
  },
);

export const acceptSponsorshipRequest = createAsyncThunk<
  {
    groupId: string;
    requestId: string;
    sponsorship: {
      id: string;
      groupId: string;
      sponsorId: string;
      sponsorName: string;
      sponseeId: string;
      sponseeName: string;
      status: string;
      startDate: FieldValue;
      createdAt: FieldValue;
      updatedAt: FieldValue;
    };
  },
  {groupId: string; requestId: string},
  {rejectValue: string}
>(
  'sponsorship/acceptRequest',
  async ({groupId, requestId}, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) return rejectWithValue('User not authenticated');

      const request = await SponsorshipRequestModel.getSponsorshipRequest(
        groupId,
        requestId,
      );

      if (!request) return rejectWithValue('Request not found');
      if (request.status !== 'pending')
        return rejectWithValue('Request already processed');

      // Get sponsor (current user) name
      const sponsorName =
        (await SponsorshipModel.getUserDisplayName(currentUser.uid)) ||
        currentUser.displayName ||
        'Unknown';

      await SponsorshipRequestModel.setSponsorshipRequestStatus(
        groupId,
        requestId,
        'accepted',
      );

      const sponsorship = await SponsorshipModel.createAcceptedSponsorship({
        groupId,
        sponsorId: currentUser.uid, // The person accepting is the sponsor
        sponsorName,
        sponseeId: request.sponseeId, // The person who made the request is the sponsee
        sponseeName: request.sponseeName,
      });
      return {groupId, requestId, sponsorship};
    } catch (error: unknown) {
      return rejectWithValue(
        extractError(error, 'Failed to accept sponsorship request'),
      );
    }
  },
);

export const rejectSponsorshipRequest = createAsyncThunk<
  {groupId: string; requestId: string},
  {groupId: string; requestId: string},
  {rejectValue: string}
>(
  'sponsorship/rejectRequest',
  async ({groupId, requestId}, {rejectWithValue}) => {
    try {
      const request = await SponsorshipRequestModel.getSponsorshipRequest(
        groupId,
        requestId,
      );

      if (!request) return rejectWithValue('Request not found');
      if (request.status !== 'pending')
        return rejectWithValue('Request already processed');

      await SponsorshipRequestModel.setSponsorshipRequestStatus(
        groupId,
        requestId,
        'rejected',
      );
      return {groupId, requestId};
    } catch (error: unknown) {
      return rejectWithValue(
        extractError(error, 'Failed to reject sponsorship request'),
      );
    }
  },
);

export const updateSponsorAvailability = createAsyncThunk<
  {groupId: string; isAvailable: boolean},
  {groupId: string; isAvailable: boolean},
  {rejectValue: string}
>(
  'sponsorship/updateAvailability',
  async ({groupId, isAvailable}, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) return rejectWithValue('User not authenticated');

      const updated = await SponsorshipModel.setSponsorAvailability(
        currentUser.uid,
        isAvailable,
      );
      if (!updated) return rejectWithValue('User data not found');

      return {groupId, isAvailable};
    } catch (error: unknown) {
      return rejectWithValue(
        extractError(error, 'Failed to update sponsor availability'),
      );
    }
  },
);

// Update the slice definition
const sponsorshipSlice = createSlice({
  name: 'sponsorship',
  initialState,
  reducers: {
    clearSponsorshipState: state => {
      state.sponsorships = sponsorshipsAdapter.getInitialState();
      state.analytics = null;
      state.chatMessages = {};
      state.loading = false;
      state.error = null;
      state.sponsors = sponsorsAdapter.getInitialState();
      state.sponsorshipRequests = sponsorshipRequestsAdapter.getInitialState();
      state.groupSponsors = {};
    },
  },
  extraReducers: builder => {
    builder
      // Fetch Group Sponsorships
      .addCase(fetchGroupSponsorships.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchGroupSponsorships.fulfilled, (state, action) => {
        state.loading = false;
        const entities = action.payload.map(convertToSponsorshipEntity);
        sponsorshipsAdapter.setAll(state.sponsorships, entities);
      })
      .addCase(fetchGroupSponsorships.rejected, (state, action) => {
        state.loading = false;
        state.error =
          (action.payload as string) || 'Failed to fetch sponsorships';
      })
      // Fetch Analytics
      .addCase(fetchSponsorshipAnalytics.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchSponsorshipAnalytics.fulfilled, (state, action) => {
        state.loading = false;
        state.analytics = action.payload;
      })
      .addCase(fetchSponsorshipAnalytics.rejected, (state, action) => {
        state.loading = false;
        state.error = (action.payload as string) || 'Failed to fetch analytics';
      })
      // Create Sponsorship
      .addCase(createNewSponsorship.fulfilled, (state, action) => {
        state.loading = false;
      })
      .addCase(createNewSponsorship.rejected, (state, action) => {
        state.loading = false;
        state.error =
          (action.payload as string) || 'Failed to create sponsorship';
      })
      // Update Status
      .addCase(updateSponsorshipStatus.fulfilled, (state, action) => {
        const {sponsorshipId, status} = action.payload;
        const sponsorship = state.sponsorships.entities[sponsorshipId];
        if (sponsorship) {
          sponsorship.status =
            status === 'completed'
              ? 'ended'
              : status === 'terminated'
                ? 'ended'
                : status;
          if (status !== 'active') {
            sponsorship.endDate = new Date().toISOString();
          }
        }
      })
      // Fetch Chat Messages
      .addCase(fetchSponsorChatMessages.fulfilled, (state, action) => {
        const {sponsorId, sponseeId, messages} = action.payload;
        const chatId = [sponsorId, sponseeId].sort().join('_');
        state.chatMessages[chatId] = messages;
      })
      // Send Chat Message
      .addCase(sendSponsorChatMessage.fulfilled, (state, action) => {
        const {sponsorId, sponseeId, message, senderId} = action.payload;
        const chatId = [sponsorId, sponseeId].sort().join('_');
        const newMessage: SponsorChatMessage = {
          id: Date.now().toString(),
          text: message,
          senderId,
          timestamp: new Date(),
          isRead: false,
        };
        if (!state.chatMessages[chatId]) {
          state.chatMessages[chatId] = [];
        }
        state.chatMessages[chatId].push(newMessage);
      })
      // Fetch Group Sponsors
      .addCase(fetchGroupSponsors.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchGroupSponsors.fulfilled, (state, action) => {
        state.loading = false;
        state.groupSponsors[action.meta.arg] = action.payload.map(
          sponsor => sponsor.id,
        );
        state.sponsors.ids = action.payload.map(sponsor => sponsor.id);
        state.sponsors.entities = action.payload.reduce<
          Record<string, SponsorEntity>
        >((acc, sponsor) => {
          acc[sponsor.id] = sponsor;
          return acc;
        }, {});
      })
      .addCase(fetchGroupSponsors.rejected, (state, action) => {
        state.loading = false;
        state.error = (action.payload as string) || 'Failed to fetch sponsors';
      })
      // Request Sponsorship
      .addCase(requestSponsorship.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(requestSponsorship.fulfilled, (state, action) => {
        state.loading = false;
        const {groupId, request} = action.payload;
        if (!request) return;

        if (!state.sponsorshipRequests.entities[request.id]) {
          state.sponsorshipRequests.ids.push(request.id);
          state.sponsorshipRequests.entities[request.id] = {
            id: request.id,
            sponseeId: request.sponseeId,
            sponseeName: request.sponseeName,
            message: request.message,
            status: 'pending' as const,
            createdAt: request.createdAt,
          };
        }
      })
      .addCase(requestSponsorship.rejected, (state, action) => {
        state.loading = false;
        state.error =
          (action.payload as string) || 'Failed to request sponsorship';
      })
      // Accept Sponsorship Request
      .addCase(acceptSponsorshipRequest.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(acceptSponsorshipRequest.fulfilled, (state, action) => {
        state.loading = false;
        const {groupId, requestId} = action.meta.arg;
        const request = sponsorshipRequestsAdapter
          .getSelectors()
          .selectById(state.sponsorshipRequests, requestId);
        if (request) {
          sponsorshipRequestsAdapter.updateOne(state.sponsorshipRequests, {
            id: requestId,
            changes: {status: 'accepted'},
          });
        }
      })
      .addCase(acceptSponsorshipRequest.rejected, (state, action) => {
        state.loading = false;
        state.error =
          (action.payload as string) || 'Failed to accept sponsorship request';
      })
      // Reject Sponsorship Request
      .addCase(rejectSponsorshipRequest.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(rejectSponsorshipRequest.fulfilled, (state, action) => {
        state.loading = false;
        const {groupId, requestId} = action.meta.arg;
        const request = sponsorshipRequestsAdapter
          .getSelectors()
          .selectById(state.sponsorshipRequests, requestId);
        if (request) {
          sponsorshipRequestsAdapter.updateOne(state.sponsorshipRequests, {
            id: requestId,
            changes: {status: 'rejected'},
          });
        }
      })
      .addCase(rejectSponsorshipRequest.rejected, (state, action) => {
        state.loading = false;
        state.error =
          (action.payload as string) || 'Failed to reject sponsorship request';
      })
      // Update Sponsor Availability
      .addCase(updateSponsorAvailability.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(updateSponsorAvailability.fulfilled, (state, action) => {
        state.loading = false;
        const {groupId, isAvailable} = action.meta.arg;
        // Remove auth state access since it's not available in this slice
        // The UI will handle updating the sponsor's availability status
      })
      .addCase(updateSponsorAvailability.rejected, (state, action) => {
        state.loading = false;
        state.error =
          (action.payload as string) || 'Failed to update sponsor availability';
      });

    // Must come last: this registers a matcher, and RTK rejects any
    // addCase that follows one. Clears the slice when the signed-in user
    // changes — see store/userScope.ts.
    addUserScopeReset(builder, initialState);
  },
});

// Optimize selectors with proper memoization
export const selectAllSponsorships = createSelector(
  [(state: RootState) => state.sponsorship.sponsorships],
  sponsorships => sponsorshipsAdapter.getSelectors().selectAll(sponsorships),
);

export const selectGroupSponsors = createSelector(
  [(state: RootState) => state.sponsorship.sponsors],
  sponsors =>
    sponsorsAdapter
      .getSelectors()
      .selectAll(sponsors)
      .filter((sponsor): sponsor is SponsorEntity => sponsor !== undefined),
);

export const selectSponsorshipRequests = createSelector(
  [(state: RootState) => state.sponsorship.sponsorshipRequests],
  requests =>
    sponsorshipRequestsAdapter
      .getSelectors()
      .selectAll(requests)
      .filter(
        (request): request is SponsorshipRequestEntity => request !== undefined,
      ),
);

export const selectSponsorSettings = (state: RootState, memberId: string) =>
  state.auth.users.entities[memberId]?.sponsorSettings;

export const selectIsSponsorAvailable = createSelector(
  [selectSponsorSettings],
  sponsorSettings => sponsorSettings?.isAvailable || false,
);

export const selectCurrentSponsees = createSelector(
  [selectAllSponsorships, (state: RootState) => state.auth.user?.uid],
  (sponsorships, userId) => {
    if (!userId) return 0;
    return sponsorships.filter(
      s => s.sponsorId === userId && s.status === 'active',
    ).length;
  },
);

export const selectActiveSponsorship = createSelector(
  [selectAllSponsorships, (state, groupId: string) => groupId],
  (sponsorships, groupId) => {
    return sponsorships.find(
      sponsorship =>
        sponsorship.groupId === groupId &&
        sponsorship.status === 'active' &&
        sponsorship.endDate === null,
    );
  },
);

export const {clearSponsorshipState} = sponsorshipSlice.actions;
export default sponsorshipSlice.reducer;

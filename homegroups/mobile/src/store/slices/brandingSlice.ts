import {
  createSlice,
  createAsyncThunk,
} from '@reduxjs/toolkit';
import {RootState} from '../types';
import {BrandingDocument} from '../../types/schema';
import {BrandingModel} from '../../models/BrandingModel';
import {IntergroupModel} from '../../models/IntergroupModel';

export interface BrandingState {
  branding: BrandingDocument | null;
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
}

const initialState: BrandingState = {
  branding: null,
  status: 'idle',
  error: null,
};

/**
 * loadBrandingForUser — resolves branding based on user's groups' orgId.
 * Accepts the list of homeGroup IDs from the auth state.
 */
export const loadBrandingForUser = createAsyncThunk<
  BrandingDocument | null,
  string[],  // homeGroupIds
  {rejectValue: string}
>('branding/loadForUser', async (homeGroupIds, {rejectWithValue}) => {
  try {
    if (!homeGroupIds || homeGroupIds.length === 0) return null;

    // Check each group for an orgId (check up to 5 groups to avoid excessive reads)
    for (const groupId of homeGroupIds.slice(0, 5)) {
      const orgId = await IntergroupModel.getGroupOrgId(groupId);
      if (!orgId) continue;

      // Load the intergroup to get brandingId
      const brandingId = await IntergroupModel.getBrandingId(orgId);
      if (!brandingId) continue;

      // Load branding document (only approved)
      const branding = await BrandingModel.getById(brandingId);
      if (!branding) continue;
      if (branding.status !== 'approved') continue;

      return branding;
    }

    return null;
  } catch (error: any) {
    return rejectWithValue(error.message || 'Failed to load branding');
  }
});

const brandingSlice = createSlice({
  name: 'branding',
  initialState,
  reducers: {
    clearBranding: state => {
      state.branding = null;
      state.status = 'idle';
      state.error = null;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(loadBrandingForUser.pending, state => {
        state.status = 'loading';
      })
      .addCase(loadBrandingForUser.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.branding = action.payload;
        state.error = null;
      })
      .addCase(loadBrandingForUser.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      });
  },
});

// Selectors
export const selectBranding = (state: RootState) =>
  (state as any).branding?.branding as BrandingDocument | null;

export const selectPrimaryColor = (state: RootState) =>
  (state as any).branding?.branding?.primaryColor ?? '#2196F3';

export const selectAccentColor = (state: RootState) =>
  (state as any).branding?.branding?.accentColor ?? '#4CAF50';

export const selectOrgName = (state: RootState) =>
  (state as any).branding?.branding?.orgName ?? 'Homegroups';

export const selectBrandingStatus = (state: RootState) =>
  (state as any).branding?.status ?? 'idle';

export const {clearBranding} = brandingSlice.actions;
export default brandingSlice.reducer;

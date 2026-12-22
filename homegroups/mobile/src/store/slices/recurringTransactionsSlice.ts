// mobile/src/store/slices/recurringTransactionsSlice.ts
import {
  createSlice,
  createAsyncThunk,
  createEntityAdapter,
  createSelector,
} from '@reduxjs/toolkit';
import {getAuth} from '@react-native-firebase/auth';
import {RootState} from '../types';
import {RecurringTransaction} from '../../types/domain/recurring-transaction';
import {RecurringTransactionModel} from '../../models/RecurringTransactionModel';
import type {NewRecurringTransaction} from '../../models/RecurringTransactionModel';

const adapter = createEntityAdapter<RecurringTransaction>({
  sortComparer: (a, b) => a.nextDate.localeCompare(b.nextDate),
});

export interface RecurringTransactionsState {
  entities: ReturnType<typeof adapter.getInitialState>;
  groupIds: Record<string, string[]>;
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
}

const initialState: RecurringTransactionsState = {
  entities: adapter.getInitialState(),
  groupIds: {},
  status: 'idle',
  error: null,
};

export const fetchRecurringTransactions = createAsyncThunk(
  'recurringTransactions/fetch',
  async (groupId: string, {rejectWithValue}) => {
    try {
      const items = await RecurringTransactionModel.getByGroup(groupId);
      return {groupId, items};
    } catch (error: any) {
      return rejectWithValue(
        error.message || 'Failed to fetch recurring transactions',
      );
    }
  },
);

export const createRecurringTransaction = createAsyncThunk(
  'recurringTransactions/create',
  async (params: NewRecurringTransaction, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) throw new Error('Not authenticated');

      return await RecurringTransactionModel.create(params, currentUser.uid);
    } catch (error: any) {
      return rejectWithValue(
        error.message || 'Failed to create recurring transaction',
      );
    }
  },
);

export const toggleRecurringActive = createAsyncThunk(
  'recurringTransactions/toggleActive',
  async (
    {id, isActive}: {id: string; isActive: boolean},
    {rejectWithValue},
  ) => {
    try {
      await RecurringTransactionModel.setActive(id, isActive);
      return {id, isActive};
    } catch (error: any) {
      return rejectWithValue(
        error.message || 'Failed to update recurring transaction',
      );
    }
  },
);

export const deleteRecurringTransaction = createAsyncThunk(
  'recurringTransactions/delete',
  async (id: string, {rejectWithValue}) => {
    try {
      await RecurringTransactionModel.delete(id);
      return id;
    } catch (error: any) {
      return rejectWithValue(
        error.message || 'Failed to delete recurring transaction',
      );
    }
  },
);

const recurringTransactionsSlice = createSlice({
  name: 'recurringTransactions',
  initialState,
  reducers: {},
  extraReducers: builder => {
    builder
      .addCase(fetchRecurringTransactions.pending, state => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchRecurringTransactions.fulfilled, (state, action) => {
        state.status = 'succeeded';
        adapter.upsertMany(state.entities, action.payload.items);
        state.groupIds[action.payload.groupId] = action.payload.items.map(
          i => i.id,
        );
      })
      .addCase(fetchRecurringTransactions.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      })
      .addCase(createRecurringTransaction.fulfilled, (state, action) => {
        adapter.upsertOne(state.entities, action.payload);
        const g = action.payload.groupId;
        state.groupIds[g] = [...(state.groupIds[g] || []), action.payload.id];
      })
      .addCase(toggleRecurringActive.fulfilled, (state, action) => {
        adapter.updateOne(state.entities, {
          id: action.payload.id,
          changes: {isActive: action.payload.isActive},
        });
      })
      .addCase(deleteRecurringTransaction.fulfilled, (state, action) => {
        adapter.removeOne(state.entities, action.payload);
      });
  },
});

export default recurringTransactionsSlice.reducer;

const selectors = adapter.getSelectors(
  (state: RootState) => state.recurringTransactions.entities,
);

export const selectRecurringByGroup = createSelector(
  [
    (state: RootState) => state.recurringTransactions.groupIds,
    selectors.selectEntities,
    (_: RootState, groupId: string) => groupId,
  ],
  (groupIds, entities, groupId) =>
    (groupIds[groupId] || [])
      .map(id => entities[id])
      .filter((r): r is RecurringTransaction => r !== undefined),
);

export const selectRecurringStatus = (state: RootState) =>
  state.recurringTransactions.status;

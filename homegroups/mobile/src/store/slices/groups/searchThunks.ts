/**
 * Group search: by coordinates (geohash callable), by name and location text
 * (models), and signed out (public callable).
 */
import {createAsyncThunk} from '@reduxjs/toolkit';
import {getAuth} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import type {HomeGroup} from '../../../types';
import {GroupModel} from '../../../models/GroupModel';
import {GroupSearchModel} from '../../../models/GroupSearchModel';

// Onboarding searches before sign-in, when the groups read rule denies the
// query. The callable returns only public fields (no admins or member count).
const searchGroupsSignedOut = async (
  name: string,
  location: string,
  limit: number,
): Promise<HomeGroup[]> => {
  const data: {name?: string; location?: string; limit: number} = {limit};
  if (name.length >= 2) {
    data.name = name;
  }
  if (location.length >= 2) {
    data.location = location;
  }
  if (!data.name && !data.location) {
    return [];
  }
  const response = await httpsCallable(
    getFunctions(),
    'searchGroupsByName',
  )(data);
  return Array.isArray(response.data) ? (response.data as HomeGroup[]) : [];
};

// Search groups by name and/or location
export const searchGroups = createAsyncThunk(
  'groups/search',
  async (
    {
      name,
      location,
      coordinates,
      limit = 20,
    }: {
      name?: string;
      location?: string;
      coordinates?: {
        latitude: number;
        longitude: number;
        radiusKm?: number;
        programType?: string;
      };
      limit?: number;
    },
    {rejectWithValue},
  ) => {
    try {
      let results: HomeGroup[] = [];

      // When coordinates are provided (and no name), use the geohash Cloud Function
      // for accurate geographic proximity search instead of a naive Firestore scan.
      if (coordinates && !name) {
        const {latitude, longitude, radiusKm, programType} = coordinates;
        const searchGroupsByLocationFn = httpsCallable(
          getFunctions(),
          'searchGroupsByLocation',
        );
        const response = await searchGroupsByLocationFn({
          lat: latitude,
          lng: longitude,
          radius: radiusKm,
          type: programType,
        });
        const data = response.data;
        results = Array.isArray(data) ? data : [];
        return results.slice(0, limit);
      }

      if (!getAuth().currentUser) {
        return await searchGroupsSignedOut(
          name?.trim() ?? '',
          location?.trim() ?? '',
          limit,
        );
      }

      const hasName = name && name.trim().length >= 2;
      const hasLocation = location && location.trim().length >= 2;

      // Search by name if provided
      if (hasName) {
        results = await GroupModel.searchGroups(name!.trim(), limit);

        // If location is also provided, filter name results by location
        if (hasLocation) {
          const locationLower = location!.toLowerCase().trim();
          results = results.filter(group => {
            const city = (group.city || '').toLowerCase();
            const state = (group.state || '').toLowerCase();
            const zip = (group.zip || '').toLowerCase();
            const groupLocation = (group.location || '').toLowerCase();
            return (
              city.includes(locationLower) ||
              state.includes(locationLower) ||
              zip.includes(locationLower) ||
              groupLocation.includes(locationLower)
            );
          });
        }
      } else if (hasLocation) {
        // Location-only text search: search by location text in city/state/zip fields
        // Try searching with location as a name (for groups named after cities)
        const nameResults = await GroupModel.searchGroups(
          location!.trim(),
          limit,
        );

        // Also search by exact city via an indexed query rather than a full scan
        const locationResults = await GroupSearchModel.getByCity(
          location!.trim(),
          limit,
        );

        // Merge and deduplicate results
        const merged = new Map<string, HomeGroup>();
        [...nameResults, ...locationResults].forEach(group => {
          if (group.id && !merged.has(group.id)) {
            merged.set(group.id, group);
          }
        });

        results = Array.from(merged.values()).slice(0, limit);
      }

      return results;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to search groups');
    }
  },
);

// Add new thunk for searching groups by location
export const searchGroupsByLocation = createAsyncThunk(
  'groups/searchByLocation',
  async (
    {
      latitude,
      longitude,
      radius = 25,
    }: {
      latitude: number;
      longitude: number;
      radius?: number;
    },
    {rejectWithValue},
  ) => {
    try {
      const groups = await GroupModel.searchGroupsByLocation(
        latitude,
        longitude,
        radius,
      );
      return groups;
    } catch (error: any) {
      return rejectWithValue(
        error.message || 'Failed to search groups by location',
      );
    }
  },
);

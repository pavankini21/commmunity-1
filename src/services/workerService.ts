import { ensureActiveSession, requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { sanitizePostgrestSearchTerm } from '../utils/validation';
import {
  applyAdaptiveMutationFallback,
  createAdaptiveMutationState,
  filterWorkersFallback,
  isSchemaQueryFallbackError,
  normalizeWorkerListingStatus,
} from '../utils/supabaseCompat';
import { fetchListingContactPhones, fetchPublicProfilesMap } from './profileService';
import type {
  AvailabilityMode,
  PublicProfile,
  WorkerListing,
  WorkerListingStatus,
} from '../types/database';

export interface WorkerSearchFilters {
  q?: string;
  tradeCategory?: string;
  skill?: string;
  city?: string;
  minExperience?: number;
  availabilityMode?: AvailabilityMode | '';
}

export type WorkerSearchTab = 'all' | 'top' | 'related';

export interface WorkerListingInput {
  trade_category: string;
  occupation_title: string;
  skills: string[];
  experience_years: number;
  description: string;
  service_city: string;
  service_area: string;
  service_radius_km: number;
  availability_mode: AvailabilityMode;
  accepting_requests: boolean;
  available_from: string | null;
  cover_image_path: string | null;
  status: WorkerListingStatus;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeWorkerListingRow(row: WorkerListing): WorkerListing {
  return {
    ...row,
    trade_category: row.trade_category ?? '',
    occupation_title: row.occupation_title ?? row.trade_category ?? 'Worker',
    skills: Array.isArray(row.skills) ? row.skills : [],
    description: row.description ?? '',
    service_city: row.service_city ?? '',
    service_area: row.service_area ?? '',
    experience_years: typeof row.experience_years === 'number' ? row.experience_years : 0,
    service_radius_km: typeof row.service_radius_km === 'number' ? row.service_radius_km : 10,
    accepting_requests: row.accepting_requests ?? true,
    status: normalizeWorkerListingStatus(row.status),
  };
}

async function executeAdaptiveWorkerMutation(
  initialPayload: Record<string, unknown>,
  context: { city: string; trade: string },
  runQuery: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
): Promise<WorkerListing> {
  const state = createAdaptiveMutationState({ initialPayload, kind: 'worker' });
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 55; attempt++) {
    if (Object.keys(state.payload).length === 0) {
      break;
    }

    const { data, error } = await runQuery(state.payload);
    if (!error && data) {
      return normalizeWorkerListingRow(data as WorkerListing);
    }

    lastError = error;

    const adapted = applyAdaptiveMutationFallback(state, error, {
      city: context.city,
      trade: context.trade,
    });
    if (!adapted) {
      break;
    }
  }

  throw new Error(formatSupabaseError(lastError, 'Could not save worker profile.'));
}

export async function searchActiveWorkers(params: {
  filters: WorkerSearchFilters;
  tab: WorkerSearchTab;
  currentUserId: string;
  preferredCity?: string;
  preferredTrades?: string[];
  page: number;
  pageSize?: number;
}): Promise<{ items: WorkerListing[]; hasMore: boolean }> {
  const client = requireSupabase();
  const pageSize = params.pageSize ?? 12;
  const from = params.page * pageSize;
  const to = from + pageSize;

  let query = client
    .from('worker_listings')
    .select('*')
    .in('status', ['Active', 'active', 'Open', 'open'])
    .eq('accepting_requests', true)
    .neq('user_id', params.currentUserId);

  const { filters, tab, preferredCity, preferredTrades } = params;

  if (filters.tradeCategory?.trim()) {
    query = query.ilike('trade_category', `%${filters.tradeCategory.trim()}%`);
  }
  if (filters.city?.trim()) {
    const c = sanitizePostgrestSearchTerm(filters.city);
    if (c) {
      query = query.or(`service_city.ilike.%${c}%,service_area.ilike.%${c}%`);
    }
  }
  if (filters.availabilityMode) {
    query = query.eq('availability_mode', filters.availabilityMode);
  }
  if (
    typeof filters.minExperience === 'number' &&
    Number.isFinite(filters.minExperience) &&
    filters.minExperience > 0
  ) {
    query = query.gte('experience_years', filters.minExperience);
  }
  if (filters.skill?.trim()) {
    query = query.contains('skills', [filters.skill.trim()]);
  }
  if (filters.q?.trim()) {
    const q = sanitizePostgrestSearchTerm(filters.q);
    if (q) {
      let matchedIds: string[] = [];
      try {
        const { data: matchedProfiles } = await client
          .from('public_profiles')
          .select('user_id')
          .ilike('display_name', `%${q}%`)
          .limit(50);

        matchedIds = ((matchedProfiles ?? []) as Array<{ user_id: string }>)
          .map((p) => p.user_id)
          .filter((id) => Boolean(id) && UUID_REGEX.test(id));
      } catch {
        matchedIds = [];
      }

      const orParts = [
        `occupation_title.ilike.%${q}%`,
        `description.ilike.%${q}%`,
        `trade_category.ilike.%${q}%`,
        `service_city.ilike.%${q}%`,
        `service_area.ilike.%${q}%`,
      ];
      if (matchedIds.length > 0) {
        orParts.push(`user_id.in.(${matchedIds.join(',')})`);
      }
      query = query.or(orParts.join(','));
    }
  }

  if (tab === 'related') {
    if (preferredTrades && preferredTrades.length > 0 && !filters.tradeCategory) {
      query = query.in('trade_category', preferredTrades);
    }
    if (preferredCity?.trim() && !filters.city?.trim()) {
      query = query.ilike('service_city', `%${preferredCity.trim()}%`);
    }
  }

  if (tab === 'top') {
    query = query.order('experience_years', { ascending: false }).order('created_at', { ascending: false });
  } else {
    query = query.order('created_at', { ascending: false });
  }

  const { data, error } = await query.range(from, to);

  if (error) {
    if (!isSchemaQueryFallbackError(error)) {
      throw new Error(formatSupabaseError(error, 'Failed to search worker profiles.'));
    }

    const fallbackRes = await client
      .from('worker_listings')
      .select('*')
      .neq('user_id', params.currentUserId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (fallbackRes.error) {
      throw new Error(formatSupabaseError(fallbackRes.error, 'Failed to search worker profiles.'));
    }

    const rawRows = ((fallbackRes.data ?? []) as WorkerListing[]).map(normalizeWorkerListingRow);
    const allUserIds = rawRows.map((w) => w.user_id);
    const [profilesMap, phonesMap] = await Promise.all([
      fetchPublicProfilesMap(allUserIds).catch((): Record<string, PublicProfile> => ({})),
      fetchListingContactPhones(allUserIds),
    ]);

    const filtered = filterWorkersFallback(rawRows, {
      currentUserId: params.currentUserId,
      q: filters.q,
      profilesMap,
    });
    const pageRows = filtered.slice(from, from + pageSize);
    return {
      items: pageRows.map((listing) => ({
        ...listing,
        public_profile: profilesMap[listing.user_id] ?? null,
        contact_phone: phonesMap[listing.user_id] ?? null,
      })),
      hasMore: filtered.length > from + pageSize,
    };
  }

  const rows = ((data ?? []) as WorkerListing[]).map(normalizeWorkerListingRow);
  const hasMore = rows.length > pageSize;
  const sliced = hasMore ? rows.slice(0, pageSize) : rows;
  const userIds = sliced.map((w) => w.user_id);
  const [profilesMap, phonesMap] = await Promise.all([
    fetchPublicProfilesMap(userIds).catch((): Record<string, PublicProfile> => ({})),
    fetchListingContactPhones(userIds),
  ]);

  const enriched = sliced.map((listing) => ({
    ...listing,
    public_profile: profilesMap[listing.user_id] ?? null,
    contact_phone: phonesMap[listing.user_id] ?? null,
  }));

  if (tab === 'top') {
    enriched.sort((a, b) => {
      const compDiff =
        (b.public_profile?.verified_completed_count ?? 0) -
        (a.public_profile?.verified_completed_count ?? 0);
      if (compDiff !== 0) return compDiff;
      return b.experience_years - a.experience_years;
    });
  }

  return { items: enriched, hasMore };
}

export async function getMyWorkerListings(userId: string): Promise<WorkerListing[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('worker_listings')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not load your worker profiles.'));
  }

  return ((data ?? []) as WorkerListing[]).map(normalizeWorkerListingRow);
}

export async function createWorkerListing(
  userId: string,
  input: WorkerListingInput
): Promise<WorkerListing> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const initialPayload: Record<string, unknown> = {
    user_id: userId,
    trade_category: input.trade_category.trim(),
    occupation_title: input.occupation_title.trim(),
    skills: input.skills,
    experience_years: input.experience_years,
    description: input.description.trim(),
    service_city: input.service_city.trim(),
    service_area: input.service_area.trim(),
    service_radius_km: input.service_radius_km,
    availability_mode: input.availability_mode,
    accepting_requests: input.accepting_requests,
    available_from: input.available_from || null,
    cover_image_path: input.cover_image_path,
    status: input.status,
  };

  return executeAdaptiveWorkerMutation(
    initialPayload,
    {
      city: input.service_city.trim(),
      trade: input.trade_category.trim(),
    },
    async (payload) =>
      await client.from('worker_listings').insert(payload).select('*').single()
  );
}

export async function updateWorkerListing(
  listingId: string,
  userId: string,
  input: Partial<WorkerListingInput>
): Promise<WorkerListing> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const initialPayload: Record<string, unknown> = {};

  if (input.trade_category !== undefined) initialPayload.trade_category = input.trade_category.trim();
  if (input.occupation_title !== undefined) initialPayload.occupation_title = input.occupation_title.trim();
  if (input.skills !== undefined) initialPayload.skills = input.skills;
  if (input.experience_years !== undefined) initialPayload.experience_years = input.experience_years;
  if (input.description !== undefined) initialPayload.description = input.description.trim();
  if (input.service_city !== undefined) initialPayload.service_city = input.service_city.trim();
  if (input.service_area !== undefined) initialPayload.service_area = input.service_area.trim();
  if (input.service_radius_km !== undefined) initialPayload.service_radius_km = input.service_radius_km;
  if (input.availability_mode !== undefined) initialPayload.availability_mode = input.availability_mode;
  if (input.accepting_requests !== undefined) initialPayload.accepting_requests = input.accepting_requests;
  if (input.available_from !== undefined) initialPayload.available_from = input.available_from || null;
  if (input.cover_image_path !== undefined) initialPayload.cover_image_path = input.cover_image_path;
  if (input.status !== undefined) initialPayload.status = input.status;

  return executeAdaptiveWorkerMutation(
    initialPayload,
    {
      city: input.service_city?.trim() ?? '',
      trade: input.trade_category?.trim() ?? 'General Worker',
    },
    async (payload) =>
      await client
        .from('worker_listings')
        .update(payload)
        .eq('id', listingId)
        .eq('user_id', userId)
        .select('*')
        .single()
  );
}

export async function deleteWorkerListing(listingId: string, userId: string): Promise<void> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const { error } = await client
    .from('worker_listings')
    .delete()
    .eq('id', listingId)
    .eq('user_id', userId);

  if (!error) return;

  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === '23503') {
    await client.from('requests').delete().eq('worker_listing_id', listingId);
    const { error: retryErr } = await client
      .from('worker_listings')
      .delete()
      .eq('id', listingId)
      .eq('user_id', userId);
    if (!retryErr) return;
    throw new Error(
      'Supabase database setup is incomplete. Please run supabase/migrations/001_localjob_schema.sql in your Supabase SQL Editor, then refresh and try again. (Cannot delete worker profile with existing requests under legacy foreign key)'
    );
  }

  throw new Error(formatSupabaseError(error, 'Could not delete worker profile.'));
}

import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { fetchPublicProfilesMap } from './profileService';
import type {
  AvailabilityMode,
  PaymentUnit,
  WorkerListing,
  WorkerListingStatus,
} from '../types/database';

export interface WorkerSearchFilters {
  q?: string;
  tradeCategory?: string;
  skill?: string;
  city?: string;
  minExperience?: number;
  maxExpectedAmount?: number;
  paymentUnit?: PaymentUnit | '';
  availabilityMode?: AvailabilityMode | '';
}

export type WorkerSearchTab = 'top' | 'related' | 'all';

export interface WorkerListingInput {
  trade_category: string;
  occupation_title: string;
  skills: string[];
  experience_years: number;
  description: string;
  expected_amount_per_worker: number;
  payment_unit: PaymentUnit;
  service_city: string;
  service_area: string;
  service_radius_km: number;
  availability_mode: AvailabilityMode;
  accepting_requests: boolean;
  available_from: string | null;
  cover_image_path: string | null;
  status: WorkerListingStatus;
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
  const to = from + pageSize; // fetch +1 to detect hasMore

  let query = client
    .from('worker_listings')
    .select('*')
    .eq('status', 'Active')
    .eq('accepting_requests', true)
    .neq('user_id', params.currentUserId);

  const { filters, tab, preferredCity, preferredTrades } = params;

  if (filters.tradeCategory?.trim()) {
    query = query.ilike('trade_category', `%${filters.tradeCategory.trim()}%`);
  }
  if (filters.city?.trim()) {
    const c = filters.city.trim();
    query = query.or(`service_city.ilike.%${c}%,service_area.ilike.%${c}%`);
  }
  if (filters.paymentUnit) {
    query = query.eq('payment_unit', filters.paymentUnit);
  }
  if (filters.availabilityMode) {
    query = query.eq('availability_mode', filters.availabilityMode);
  }
  if (typeof filters.minExperience === 'number' && filters.minExperience > 0) {
    query = query.gte('experience_years', filters.minExperience);
  }
  if (typeof filters.maxExpectedAmount === 'number' && filters.maxExpectedAmount > 0) {
    query = query.lte('expected_amount_per_worker', filters.maxExpectedAmount);
  }
  if (filters.skill?.trim()) {
    query = query.contains('skills', [filters.skill.trim()]);
  }
  if (filters.q?.trim()) {
    const q = filters.q.trim().replace(/,/g, ' ');
    query = query.or(
      `occupation_title.ilike.%${q}%,description.ilike.%${q}%,trade_category.ilike.%${q}%,service_area.ilike.%${q}%`
    );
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
    throw new Error(formatSupabaseError(error, 'Failed to search worker listings.'));
  }

  const rows = (data ?? []) as WorkerListing[];
  const hasMore = rows.length > pageSize;
  const sliced = hasMore ? rows.slice(0, pageSize) : rows;
  const profilesMap = await fetchPublicProfilesMap(sliced.map((w) => w.user_id));

  const enriched = sliced.map((listing) => ({
    ...listing,
    expected_amount_per_worker: Number(listing.expected_amount_per_worker),
    public_profile: profilesMap[listing.user_id] ?? null,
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
    throw new Error(formatSupabaseError(error, 'Could not load your worker listings.'));
  }

  return ((data ?? []) as WorkerListing[]).map((row) => ({
    ...row,
    expected_amount_per_worker: Number(row.expected_amount_per_worker),
  }));
}

export async function createWorkerListing(
  userId: string,
  input: WorkerListingInput
): Promise<WorkerListing> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('worker_listings')
    .insert({
      user_id: userId,
      trade_category: input.trade_category.trim(),
      occupation_title: input.occupation_title.trim(),
      skills: input.skills,
      experience_years: input.experience_years,
      description: input.description.trim(),
      expected_amount_per_worker: input.expected_amount_per_worker,
      currency_code: 'INR',
      payment_unit: input.payment_unit,
      service_city: input.service_city.trim(),
      service_area: input.service_area.trim(),
      service_radius_km: input.service_radius_km,
      availability_mode: input.availability_mode,
      accepting_requests: input.accepting_requests,
      available_from: input.available_from || null,
      cover_image_path: input.cover_image_path,
      status: input.status,
    })
    .select('*')
    .single();

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not create worker listing.'));
  }

  return {
    ...(data as WorkerListing),
    expected_amount_per_worker: Number((data as WorkerListing).expected_amount_per_worker),
  };
}

export async function updateWorkerListing(
  listingId: string,
  userId: string,
  input: Partial<WorkerListingInput>
): Promise<WorkerListing> {
  const client = requireSupabase();
  const payload: Record<string, unknown> = {};

  if (input.trade_category !== undefined) payload.trade_category = input.trade_category.trim();
  if (input.occupation_title !== undefined) payload.occupation_title = input.occupation_title.trim();
  if (input.skills !== undefined) payload.skills = input.skills;
  if (input.experience_years !== undefined) payload.experience_years = input.experience_years;
  if (input.description !== undefined) payload.description = input.description.trim();
  if (input.expected_amount_per_worker !== undefined) {
    payload.expected_amount_per_worker = input.expected_amount_per_worker;
    payload.currency_code = 'INR';
  }
  if (input.payment_unit !== undefined) payload.payment_unit = input.payment_unit;
  if (input.service_city !== undefined) payload.service_city = input.service_city.trim();
  if (input.service_area !== undefined) payload.service_area = input.service_area.trim();
  if (input.service_radius_km !== undefined) payload.service_radius_km = input.service_radius_km;
  if (input.availability_mode !== undefined) payload.availability_mode = input.availability_mode;
  if (input.accepting_requests !== undefined) payload.accepting_requests = input.accepting_requests;
  if (input.available_from !== undefined) payload.available_from = input.available_from || null;
  if (input.cover_image_path !== undefined) payload.cover_image_path = input.cover_image_path;
  if (input.status !== undefined) payload.status = input.status;

  const { data, error } = await client
    .from('worker_listings')
    .update(payload)
    .eq('id', listingId)
    .eq('user_id', userId)
    .select('*')
    .single();

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not update worker listing.'));
  }

  return {
    ...(data as WorkerListing),
    expected_amount_per_worker: Number((data as WorkerListing).expected_amount_per_worker),
  };
}

export async function deleteWorkerListing(listingId: string, userId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('worker_listings')
    .delete()
    .eq('id', listingId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not delete worker listing.'));
  }
}

export async function getRecentActiveWorkers(limit = 3): Promise<WorkerListing[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('worker_listings')
    .select('*')
    .eq('status', 'Active')
    .eq('accepting_requests', true)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw error;
  }

  const rows = (data ?? []) as WorkerListing[];
  if (rows.length === 0) return [];
  const profilesMap = await fetchPublicProfilesMap(rows.map((w) => w.user_id));

  return rows.map((listing) => ({
    ...listing,
    expected_amount_per_worker: Number(listing.expected_amount_per_worker),
    public_profile: profilesMap[listing.user_id] ?? null,
  }));
}

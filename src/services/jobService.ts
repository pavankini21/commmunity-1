import { ensureActiveSession, requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { sanitizePostgrestSearchTerm } from '../utils/validation';
import {
  applyAdaptiveMutationFallback,
  createAdaptiveMutationState,
  filterWorkPostsFallback,
  isSchemaQueryFallbackError,
  normalizeWorkPostStatus,
} from '../utils/supabaseCompat';
import { fetchListingContactPhones, fetchPublicProfilesMap } from './profileService';
import type {
  PublicProfile,
  ScheduleType,
  WorkPost,
  WorkPostStatus,
  WorkerListing,
} from '../types/database';

export interface JobSearchFilters {
  q?: string;
  tradeCategory?: string;
  city?: string;
  skill?: string;
  duration?: string;
  scheduleType?: ScheduleType | '';
  startDate?: string;
}

export type JobSearchTab = 'all' | 'related';

export interface WorkPostInput {
  title: string;
  description: string;
  trade_category: string;
  required_skills: string[];
  location: string;
  city: string;
  area: string;
  duration: string;
  workers_required: number;
  schedule_type: ScheduleType;
  start_at: string | null;
  end_at: string | null;
  cover_image_path: string | null;
}

function normalizeWorkPostRow(row: WorkPost): WorkPost {
  return {
    ...row,
    title: row.title ?? 'Work Requirement',
    trade_category: row.trade_category ?? '',
    description: row.description ?? '',
    required_skills: Array.isArray(row.required_skills) ? row.required_skills : [],
    location: row.location ?? '',
    city: row.city ?? '',
    area: row.area ?? '',
    duration: row.duration ?? '',
    workers_required: typeof row.workers_required === 'number' ? row.workers_required : 1,
    filled_count: typeof row.filled_count === 'number' ? row.filled_count : 0,
    status: normalizeWorkPostStatus(row.status),
  };
}

async function executeAdaptiveWorkPostMutation(
  initialPayload: Record<string, unknown>,
  context: { location: string; city: string; trade: string },
  runQuery: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
): Promise<WorkPost> {
  const state = createAdaptiveMutationState({ initialPayload, kind: 'work_post' });
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 55; attempt++) {
    if (Object.keys(state.payload).length === 0) {
      break;
    }

    const { data, error } = await runQuery(state.payload);
    if (!error && data) {
      return normalizeWorkPostRow(data as WorkPost);
    }

    lastError = error;

    const adapted = applyAdaptiveMutationFallback(state, error, context);
    if (!adapted) {
      break;
    }
  }

  throw new Error(formatSupabaseError(lastError, 'Failed to save work post.'));
}

export async function searchOpenJobs(params: {
  filters: JobSearchFilters;
  tab: JobSearchTab;
  currentUserId: string;
  myListings: WorkerListing[];
  profileCity?: string;
  page: number;
  pageSize?: number;
}): Promise<{ items: WorkPost[]; hasMore: boolean }> {
  const client = requireSupabase();
  const pageSize = params.pageSize ?? 12;
  const from = params.page * pageSize;
  const to = from + pageSize;

  let query = client
    .from('work_posts')
    .select('*')
    .in('status', ['Open', 'open', 'Active', 'active'])
    .neq('user_id', params.currentUserId);

  const { filters, tab, myListings, profileCity } = params;

  if (filters.tradeCategory?.trim()) {
    query = query.ilike('trade_category', `%${filters.tradeCategory.trim()}%`);
  }
  if (filters.city?.trim()) {
    const c = sanitizePostgrestSearchTerm(filters.city);
    if (c) {
      query = query.or(`city.ilike.%${c}%,area.ilike.%${c}%,location.ilike.%${c}%`);
    }
  }
  if (filters.duration?.trim()) {
    query = query.ilike('duration', `%${filters.duration.trim()}%`);
  }
  if (filters.scheduleType) {
    query = query.eq('schedule_type', filters.scheduleType);
  }
  if (filters.startDate) {
    query = query.gte('start_at', new Date(filters.startDate).toISOString());
  }
  if (filters.skill?.trim()) {
    query = query.contains('required_skills', [filters.skill.trim()]);
  }
  if (filters.q?.trim()) {
    const q = sanitizePostgrestSearchTerm(filters.q);
    if (q) {
      query = query.or(
        `title.ilike.%${q}%,description.ilike.%${q}%,trade_category.ilike.%${q}%,city.ilike.%${q}%,area.ilike.%${q}%`
      );
    }
  }

  if (tab === 'related') {
    const activeListings = myListings.filter((l) => l.status === 'Active');
    const userTrades = Array.from(new Set(activeListings.map((l) => l.trade_category)));
    const userCities = Array.from(
      new Set(
        activeListings
          .map((l) => sanitizePostgrestSearchTerm(l.service_city))
          .concat(profileCity ? [sanitizePostgrestSearchTerm(profileCity)] : [])
          .filter(Boolean)
      )
    );

    if (userTrades.length > 0 && !filters.tradeCategory) {
      query = query.in('trade_category', userTrades);
    }
    if (userCities.length > 0 && !filters.city?.trim()) {
      const cityOr = userCities.map((c) => `city.ilike.%${c}%`).join(',');
      query = query.or(cityOr);
    }
  }

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    if (!isSchemaQueryFallbackError(error)) {
      throw new Error(formatSupabaseError(error, 'Failed to load open work posts.'));
    }

    const fallbackRes = await client
      .from('work_posts')
      .select('*')
      .neq('user_id', params.currentUserId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (fallbackRes.error) {
      throw new Error(formatSupabaseError(fallbackRes.error, 'Failed to load open work posts.'));
    }

    const rawRows = ((fallbackRes.data ?? []) as WorkPost[]).map(normalizeWorkPostRow);
    const filtered = filterWorkPostsFallback(rawRows, {
      currentUserId: params.currentUserId,
      q: filters.q,
    });
    const pageRows = filtered.slice(from, from + pageSize);
    const userIds = pageRows.map((j) => j.user_id);
    const [profilesMap, phonesMap] = await Promise.all([
      fetchPublicProfilesMap(userIds).catch((): Record<string, PublicProfile> => ({})),
      fetchListingContactPhones(userIds),
    ]);

    return {
      items: pageRows.map((job) => ({
        ...job,
        hirer_profile: profilesMap[job.user_id] ?? null,
        contact_phone: phonesMap[job.user_id] ?? null,
      })),
      hasMore: filtered.length > from + pageSize,
    };
  }

  const rows = ((data ?? []) as WorkPost[])
    .map(normalizeWorkPostRow)
    .filter((job) => job.status === 'Open' && job.filled_count < job.workers_required);
  const hasMore = rows.length > pageSize;
  const sliced = hasMore ? rows.slice(0, pageSize) : rows;
  const userIds = sliced.map((j) => j.user_id);
  const [profilesMap, phonesMap] = await Promise.all([
    fetchPublicProfilesMap(userIds).catch((): Record<string, PublicProfile> => ({})),
    fetchListingContactPhones(userIds),
  ]);

  return {
    items: sliced.map((job) => ({
      ...job,
      hirer_profile: profilesMap[job.user_id] ?? null,
      contact_phone: phonesMap[job.user_id] ?? null,
    })),
    hasMore,
  };
}

export async function getMyWorkPosts(userId: string): Promise<WorkPost[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('work_posts')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not load your work posts.'));
  }

  return ((data ?? []) as WorkPost[]).map(normalizeWorkPostRow);
}

export async function createWorkPost(userId: string, input: WorkPostInput): Promise<WorkPost> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const initialPayload: Record<string, unknown> = {
    user_id: userId,
    title: input.title.trim(),
    description: input.description.trim(),
    trade_category: input.trade_category.trim(),
    required_skills: input.required_skills,
    location: input.location.trim(),
    city: input.city.trim(),
    area: input.area.trim(),
    duration: input.duration.trim(),
    workers_required: input.workers_required,
    filled_count: 0,
    schedule_type: input.schedule_type,
    start_at: input.start_at || null,
    end_at: input.end_at || null,
    cover_image_path: input.cover_image_path,
    status: 'Open',
  };

  return executeAdaptiveWorkPostMutation(
    initialPayload,
    {
      location: input.location.trim(),
      city: input.city.trim(),
      trade: input.trade_category.trim(),
    },
    async (payload) =>
      await client.from('work_posts').insert(payload).select('*').single()
  );
}

export async function updateWorkPost(
  jobId: string,
  userId: string,
  input: Partial<WorkPostInput> & { status?: WorkPostStatus }
): Promise<WorkPost> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const initialPayload: Record<string, unknown> = {};

  if (input.title !== undefined) initialPayload.title = input.title.trim();
  if (input.description !== undefined) initialPayload.description = input.description.trim();
  if (input.trade_category !== undefined) initialPayload.trade_category = input.trade_category.trim();
  if (input.required_skills !== undefined) initialPayload.required_skills = input.required_skills;
  if (input.location !== undefined) initialPayload.location = input.location.trim();
  if (input.city !== undefined) initialPayload.city = input.city.trim();
  if (input.area !== undefined) initialPayload.area = input.area.trim();
  if (input.duration !== undefined) initialPayload.duration = input.duration.trim();
  if (input.workers_required !== undefined) initialPayload.workers_required = input.workers_required;
  if (input.schedule_type !== undefined) initialPayload.schedule_type = input.schedule_type;
  if (input.start_at !== undefined) initialPayload.start_at = input.start_at || null;
  if (input.end_at !== undefined) initialPayload.end_at = input.end_at || null;
  if (input.cover_image_path !== undefined) initialPayload.cover_image_path = input.cover_image_path;
  if (input.status !== undefined) initialPayload.status = input.status;

  return executeAdaptiveWorkPostMutation(
    initialPayload,
    {
      location: input.location?.trim() ?? '',
      city: input.city?.trim() ?? '',
      trade: input.trade_category?.trim() ?? 'General Work',
    },
    async (payload) =>
      await client
        .from('work_posts')
        .update(payload)
        .eq('id', jobId)
        .eq('user_id', userId)
        .select('*')
        .single()
  );
}

export async function deleteWorkPost(jobId: string, userId: string): Promise<void> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const { error } = await client
    .from('work_posts')
    .delete()
    .eq('id', jobId)
    .eq('user_id', userId);

  if (!error) return;

  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === '23503') {
    await client.from('requests').delete().eq('work_post_id', jobId);
    const { error: retryErr } = await client
      .from('work_posts')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId);
    if (!retryErr) return;
    throw new Error(
      'Supabase database setup is incomplete. Please run supabase/migrations/001_localjob_schema.sql in your Supabase SQL Editor, then refresh and try again. (Cannot delete work post with existing requests under legacy foreign key)'
    );
  }

  throw new Error(formatSupabaseError(error, 'Could not delete work post.'));
}

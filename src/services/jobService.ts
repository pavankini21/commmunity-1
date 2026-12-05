import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { fetchPublicProfilesMap } from './profileService';
import type {
  PaymentUnit,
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
  paymentUnit?: PaymentUnit | '';
  duration?: string;
  scheduleType?: ScheduleType | '';
  startDate?: string;
}

export type JobSearchTab = 'related' | 'all';

export interface WorkPostInput {
  title: string;
  description: string;
  trade_category: string;
  required_skills: string[];
  location: string;
  city: string;
  area: string;
  payment_amount_per_worker: number;
  payment_unit: PaymentUnit;
  duration: string;
  workers_required: number;
  schedule_type: ScheduleType;
  start_at: string | null;
  end_at: string | null;
  cover_image_path: string | null;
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
    .eq('status', 'Open')
    .neq('user_id', params.currentUserId);

  const { filters, tab, myListings, profileCity } = params;

  if (filters.tradeCategory?.trim()) {
    query = query.ilike('trade_category', `%${filters.tradeCategory.trim()}%`);
  }
  if (filters.city?.trim()) {
    const c = filters.city.trim();
    query = query.or(`city.ilike.%${c}%,area.ilike.%${c}%,location.ilike.%${c}%`);
  }
  if (filters.paymentUnit) {
    query = query.eq('payment_unit', filters.paymentUnit);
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
    const q = filters.q.trim().replace(/,/g, ' ');
    query = query.or(
      `title.ilike.%${q}%,description.ilike.%${q}%,trade_category.ilike.%${q}%,location.ilike.%${q}%`
    );
  }

  // Transparent rule-based Related Work filter using the user's own active trade listings & cities
  if (tab === 'related') {
    const activeListings = myListings.filter((l) => l.status === 'Active');
    const userTrades = Array.from(new Set(activeListings.map((l) => l.trade_category)));
    const userCities = Array.from(
      new Set(
        activeListings
          .map((l) => l.service_city.trim())
          .concat(profileCity?.trim() ? [profileCity.trim()] : [])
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
    throw new Error(formatSupabaseError(error, 'Failed to load open jobs.'));
  }

  const rows = ((data ?? []) as WorkPost[]).filter(
    (job) => job.status === 'Open' && job.filled_count < job.workers_required
  );
  const hasMore = rows.length > pageSize;
  const sliced = hasMore ? rows.slice(0, pageSize) : rows;
  const profilesMap = await fetchPublicProfilesMap(sliced.map((j) => j.user_id));

  return {
    items: sliced.map((job) => ({
      ...job,
      payment_amount_per_worker: Number(job.payment_amount_per_worker),
      hirer_profile: profilesMap[job.user_id] ?? null,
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
    throw new Error(formatSupabaseError(error, 'Could not load your job posts.'));
  }

  return ((data ?? []) as WorkPost[]).map((row) => ({
    ...row,
    payment_amount_per_worker: Number(row.payment_amount_per_worker),
  }));
}

export async function createWorkPost(userId: string, input: WorkPostInput): Promise<WorkPost> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('work_posts')
    .insert({
      user_id: userId,
      title: input.title.trim(),
      description: input.description.trim(),
      trade_category: input.trade_category.trim(),
      required_skills: input.required_skills,
      location: input.location.trim(),
      city: input.city.trim(),
      area: input.area.trim(),
      payment_amount_per_worker: input.payment_amount_per_worker,
      currency_code: 'INR',
      payment_unit: input.payment_unit,
      duration: input.duration.trim(),
      workers_required: input.workers_required,
      filled_count: 0,
      schedule_type: input.schedule_type,
      start_at: input.start_at || null,
      end_at: input.end_at || null,
      cover_image_path: input.cover_image_path,
      status: 'Open',
    })
    .select('*')
    .single();

  if (error) {
    throw new Error(formatSupabaseError(error, 'Failed to post job.'));
  }

  return {
    ...(data as WorkPost),
    payment_amount_per_worker: Number((data as WorkPost).payment_amount_per_worker),
  };
}

export async function updateWorkPost(
  jobId: string,
  userId: string,
  input: Partial<WorkPostInput> & { status?: WorkPostStatus }
): Promise<WorkPost> {
  const client = requireSupabase();
  const payload: Record<string, unknown> = {};

  if (input.title !== undefined) payload.title = input.title.trim();
  if (input.description !== undefined) payload.description = input.description.trim();
  if (input.trade_category !== undefined) payload.trade_category = input.trade_category.trim();
  if (input.required_skills !== undefined) payload.required_skills = input.required_skills;
  if (input.location !== undefined) payload.location = input.location.trim();
  if (input.city !== undefined) payload.city = input.city.trim();
  if (input.area !== undefined) payload.area = input.area.trim();
  if (input.payment_amount_per_worker !== undefined) {
    payload.payment_amount_per_worker = input.payment_amount_per_worker;
    payload.currency_code = 'INR';
  }
  if (input.payment_unit !== undefined) payload.payment_unit = input.payment_unit;
  if (input.duration !== undefined) payload.duration = input.duration.trim();
  if (input.workers_required !== undefined) payload.workers_required = input.workers_required;
  if (input.schedule_type !== undefined) payload.schedule_type = input.schedule_type;
  if (input.start_at !== undefined) payload.start_at = input.start_at || null;
  if (input.end_at !== undefined) payload.end_at = input.end_at || null;
  if (input.cover_image_path !== undefined) payload.cover_image_path = input.cover_image_path;
  if (input.status !== undefined) payload.status = input.status;

  const { data, error } = await client
    .from('work_posts')
    .update(payload)
    .eq('id', jobId)
    .eq('user_id', userId)
    .select('*')
    .single();

  if (error) {
    throw new Error(formatSupabaseError(error, 'Failed to update job post.'));
  }

  return {
    ...(data as WorkPost),
    payment_amount_per_worker: Number((data as WorkPost).payment_amount_per_worker),
  };
}

export async function getRecentOpenJobs(limit = 3): Promise<WorkPost[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('work_posts')
    .select('*')
    .eq('status', 'Open')
    .order('created_at', { ascending: false })
    .limit(limit * 2);

  if (error) {
    throw error;
  }

  const rows = ((data ?? []) as WorkPost[])
    .filter((job) => job.status === 'Open' && job.filled_count < job.workers_required)
    .slice(0, limit);

  if (rows.length === 0) return [];
  const profilesMap = await fetchPublicProfilesMap(rows.map((j) => j.user_id));

  return rows.map((job) => ({
    ...job,
    payment_amount_per_worker: Number(job.payment_amount_per_worker),
    hirer_profile: profilesMap[job.user_id] ?? null,
  }));
}

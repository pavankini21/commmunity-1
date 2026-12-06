import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { fetchPublicProfilesMap } from './profileService';
import type {
  ContactDetails,
  RequestStatus,
  WorkPost,
  WorkRequest,
  WorkerListing,
} from '../types/database';

export async function getMyRequests(userId: string): Promise<WorkRequest[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('requests')
    .select('*')
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not load requests.'));
  }

  const rows = (data ?? []) as WorkRequest[];
  if (rows.length === 0) return [];

  const profileIds = rows.flatMap((r) => [r.sender_id, r.receiver_id]);
  const jobIds = Array.from(
    new Set(rows.map((r) => r.work_post_id).filter((v): v is string => Boolean(v)))
  );
  const listingIds = Array.from(
    new Set(rows.map((r) => r.worker_listing_id).filter((v): v is string => Boolean(v)))
  );

  const [profilesMap, jobsRes, listingsRes] = await Promise.all([
    fetchPublicProfilesMap(profileIds),
    jobIds.length > 0
      ? client.from('work_posts').select('*').in('id', jobIds)
      : Promise.resolve({ data: [], error: null }),
    listingIds.length > 0
      ? client.from('worker_listings').select('*').in('id', listingIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const jobsMap: Record<string, WorkPost> = {};
  for (const job of (jobsRes.data ?? []) as WorkPost[]) {
    jobsMap[job.id] = job;
  }

  const listingsMap: Record<string, WorkerListing> = {};
  for (const listing of (listingsRes.data ?? []) as WorkerListing[]) {
    listingsMap[listing.id] = listing;
  }

  return rows.map((req) => ({
    ...req,
    sender_profile: profilesMap[req.sender_id] ?? null,
    receiver_profile: profilesMap[req.receiver_id] ?? null,
    work_post: req.work_post_id ? (jobsMap[req.work_post_id] ?? null) : null,
    worker_listing: req.worker_listing_id ? (listingsMap[req.worker_listing_id] ?? null) : null,
  }));
}

export async function createWorkRequest(params: {
  workPostId?: string;
  workerListingId?: string;
  message: string;
  requestedStartAt?: string | null;
  requestedEndAt?: string | null;
}): Promise<WorkRequest> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('create_work_request', {
    p_work_post_id: params.workPostId ?? null,
    p_worker_listing_id: params.workerListingId ?? null,
    p_message: params.message.trim(),
    p_requested_start_at: params.requestedStartAt ?? null,
    p_requested_end_at: params.requestedEndAt ?? null,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not submit request.'));
  }

  return data as WorkRequest;
}

export async function acceptWorkRequest(requestId: string): Promise<WorkRequest> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('accept_work_request', {
    p_request_id: requestId,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not accept request.'));
  }

  return data as WorkRequest;
}

export async function transitionRequestStatus(
  requestId: string,
  nextStatus: Exclude<RequestStatus, 'Request Sent' | 'Accepted'>,
  disputeReason?: string
): Promise<WorkRequest> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('transition_request_status', {
    p_request_id: requestId,
    p_next_status: nextStatus,
    p_dispute_reason: disputeReason ?? null,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not update request status.'));
  }

  return data as WorkRequest;
}

export async function getRequestContactDetails(requestId: string): Promise<ContactDetails> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_request_contact_details', {
    p_request_id: requestId,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not load participant contact details.'));
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new Error('Contact details are not available for this request.');
  }
  return row as ContactDetails;
}

export async function getOwnerContactDetails(params: {
  workPostId?: string;
  workerListingId?: string;
}): Promise<ContactDetails> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_owner_contact_details', {
    p_work_post_id: params.workPostId ?? null,
    p_worker_listing_id: params.workerListingId ?? null,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not load contact details.'));
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new Error('Contact details are not available.');
  }
  return row as ContactDetails;
}

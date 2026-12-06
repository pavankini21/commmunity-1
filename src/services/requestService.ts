import { ensureActiveSession, requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import {
  applyAdaptiveMutationFallback,
  createAdaptiveMutationState,
  formatSchemaSetupDiagnostic,
  isDirectRequestMutationBlocked,
  isInvalidStateRpcError,
  isRecoverableRpcFallbackError,
  isVacancyOrUnavailableRpcError,
  normalizeRequestStatus,
  shouldFallbackOnAcceptError,
  shouldFallbackOnTransitionError,
  shouldTreatVacancyErrorAsSchemaMismatch,
} from '../utils/supabaseCompat';
import { fetchPublicProfilesMap } from './profileService';
import type {
  ContactDetails,
  RequestStatus,
  WorkPost,
  WorkRequest,
  WorkerListing,
} from '../types/database';

function normalizeWorkRequestRow(row: WorkRequest): WorkRequest {
  return {
    ...row,
    message: row.message ?? '',
    status: normalizeRequestStatus(row.status),
  };
}

function buildSchemaSetupRequiredError(detail: string): Error {
  return new Error(
    `Supabase database setup is incomplete. Please run supabase/migrations/001_localjob_schema.sql in your Supabase SQL Editor, then refresh and try again. (${detail})`
  );
}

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

  const rows = ((data ?? []) as WorkRequest[]).map(normalizeWorkRequestRow);
  if (rows.length === 0) return [];

  const profileIds = rows.flatMap((r) => [r.sender_id, r.receiver_id]);
  const jobIds = Array.from(
    new Set(rows.map((r) => r.work_post_id).filter((v): v is string => Boolean(v)))
  );
  const listingIds = Array.from(
    new Set(rows.map((r) => r.worker_listing_id).filter((v): v is string => Boolean(v)))
  );

  const [profilesMap, jobsRes, listingsRes] = await Promise.all([
    fetchPublicProfilesMap(profileIds).catch(() => ({} as Record<string, never>)),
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

async function createWorkRequestFallback(params: {
  workPostId?: string;
  workerListingId?: string;
  message: string;
  requestedStartAt?: string | null;
  requestedEndAt?: string | null;
  prefetchedWorkPost?: WorkPost | null;
  prefetchedWorkerListing?: WorkerListing | null;
}): Promise<{ inserted: WorkRequest | null; error: unknown }> {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();
  const senderId = userData.user?.id;
  if (!senderId) {
    return {
      inserted: null,
      error: { code: 'P0001', message: 'AUTHENTICATION_REQUIRED: You must be signed in.' },
    };
  }

  let receiverId = '';
  let targetTitle = '';
  let targetStartAt: string | null = params.requestedStartAt ?? null;
  let targetEndAt: string | null = params.requestedEndAt ?? null;

  if (params.workPostId) {
    let job = params.prefetchedWorkPost ?? null;
    if (!job) {
      const { data: post } = await client
        .from('work_posts')
        .select('*')
        .eq('id', params.workPostId)
        .maybeSingle();
      job = (post as WorkPost | null) ?? null;
    }
    if (!job) {
      return { inserted: null, error: null };
    }
    if (job.user_id === senderId) {
      throw new Error('You cannot submit an application or hiring request to yourself.');
    }
    if (!shouldTreatVacancyErrorAsSchemaMismatch({ workPost: job })) {
      return {
        inserted: null,
        error: { code: 'P0001', message: 'NO_VACANCY: All worker vacancies for this job post have already been filled.' },
      };
    }
    receiverId = job.user_id;
    targetTitle = job.title ?? 'your work post';
    targetStartAt = targetStartAt ?? job.start_at ?? null;
    targetEndAt = targetEndAt ?? job.end_at ?? null;
  } else if (params.workerListingId) {
    let wl = params.prefetchedWorkerListing ?? null;
    if (!wl) {
      const { data: listing } = await client
        .from('worker_listings')
        .select('*')
        .eq('id', params.workerListingId)
        .maybeSingle();
      wl = (listing as WorkerListing | null) ?? null;
    }
    if (!wl) {
      return { inserted: null, error: null };
    }
    if (wl.user_id === senderId) {
      throw new Error('You cannot submit an application or hiring request to yourself.');
    }
    if (!shouldTreatVacancyErrorAsSchemaMismatch({ workerListing: wl })) {
      return {
        inserted: null,
        error: { code: 'P0001', message: 'LISTING_UNAVAILABLE: This worker profile is not accepting requests.' },
      };
    }
    receiverId = wl.user_id;
    targetTitle = wl.occupation_title ?? wl.trade_category ?? 'your worker profile';
  } else {
    return { inserted: null, error: null };
  }

  const initialPayload: Record<string, unknown> = {
    sender_id: senderId,
    receiver_id: receiverId,
    worker_id: params.workPostId ? senderId : receiverId,
    hirer_id: params.workPostId ? receiverId : senderId,
    work_post_id: params.workPostId ?? null,
    worker_listing_id: params.workerListingId ?? null,
    message: params.message.trim(),
    requested_start_at: targetStartAt,
    requested_end_at: targetEndAt,
    status: 'Request Sent',
  };

  const state = createAdaptiveMutationState({ initialPayload, kind: 'request' });
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 25; attempt++) {
    if (Object.keys(state.payload).length === 0) break;

    const { data, error } = await client
      .from('requests')
      .insert(state.payload)
      .select('*')
      .single();

    if (!error && data) {
      const inserted = normalizeWorkRequestRow(data as WorkRequest);
      try {
        await client.from('notifications').insert({
          user_id: receiverId,
          request_id: inserted.id,
          notification_type: 'request_received',
          title: 'Work Request Received',
          message: `You received a new work request for "${targetTitle}".`,
        });
      } catch {
        // Non-fatal
      }
      return { inserted, error: null };
    }

    lastError = error;
    if (!applyAdaptiveMutationFallback(state, error)) {
      break;
    }
  }

  return { inserted: null, error: lastError };
}

export async function createWorkRequest(params: {
  workPostId?: string;
  workerListingId?: string;
  message: string;
  requestedStartAt?: string | null;
  requestedEndAt?: string | null;
  prefetchedWorkPost?: WorkPost | null;
  prefetchedWorkerListing?: WorkerListing | null;
}): Promise<WorkRequest> {
  const client = requireSupabase();
  await ensureActiveSession();
  const { data, error } = await client.rpc('create_work_request', {
    p_work_post_id: params.workPostId ?? null,
    p_worker_listing_id: params.workerListingId ?? null,
    p_message: params.message.trim(),
    p_requested_start_at: params.requestedStartAt ?? null,
    p_requested_end_at: params.requestedEndAt ?? null,
  });

  if (!error && data) {
    return normalizeWorkRequestRow(data as WorkRequest);
  }

  if (error && isRecoverableRpcFallbackError(error)) {
    const fb = await createWorkRequestFallback(params);
    if (fb.inserted) {
      return fb.inserted;
    }
    if (fb.error && isDirectRequestMutationBlocked(fb.error)) {
      throw buildSchemaSetupRequiredError(
        formatSchemaSetupDiagnostic('create_work_request failed', error, fb.error)
      );
    }
    if (fb.error) {
      throw new Error(formatSupabaseError(fb.error, 'Could not submit request.'));
    }
  }

  if (error && isVacancyOrUnavailableRpcError(error)) {
    let prefetchedWorkPost: WorkPost | null = params.prefetchedWorkPost ?? null;
    let prefetchedWorkerListing: WorkerListing | null = params.prefetchedWorkerListing ?? null;

    if (!prefetchedWorkPost && params.workPostId) {
      const { data: post } = await client
        .from('work_posts')
        .select('*')
        .eq('id', params.workPostId)
        .maybeSingle();
      prefetchedWorkPost = (post as WorkPost | null) ?? null;
    } else if (!prefetchedWorkerListing && params.workerListingId) {
      const { data: listing } = await client
        .from('worker_listings')
        .select('*')
        .eq('id', params.workerListingId)
        .maybeSingle();
      prefetchedWorkerListing = (listing as WorkerListing | null) ?? null;
    }

    const errMsg =
      typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message)
        : '';
    const isUnprefixedLegacyAvailability =
      !errMsg.includes('NO_VACANCY') && !errMsg.includes('LISTING_UNAVAILABLE');

    if (
      shouldTreatVacancyErrorAsSchemaMismatch({
        workPost: prefetchedWorkPost,
        workerListing: prefetchedWorkerListing,
      }) ||
      (isUnprefixedLegacyAvailability && !prefetchedWorkPost && !prefetchedWorkerListing)
    ) {
      const fb = await createWorkRequestFallback({
        ...params,
        prefetchedWorkPost,
        prefetchedWorkerListing,
      });
      if (fb.inserted) {
        return fb.inserted;
      }
      if (
        fb.error &&
        (isDirectRequestMutationBlocked(fb.error) || isVacancyOrUnavailableRpcError(fb.error))
      ) {
        throw buildSchemaSetupRequiredError(
          formatSchemaSetupDiagnostic('create_work_request availability mismatch', error, fb.error)
        );
      }
      if (fb.error) {
        throw new Error(formatSupabaseError(fb.error, 'Could not submit request.'));
      }
    }
  }

  throw new Error(formatSupabaseError(error, 'Could not submit request.'));
}

export async function acceptWorkRequest(requestId: string): Promise<WorkRequest> {
  const client = requireSupabase();
  await ensureActiveSession();
  const { data, error } = await client.rpc('accept_work_request', {
    p_request_id: requestId,
  });

  if (!error && data) {
    return normalizeWorkRequestRow(data as WorkRequest);
  }

  if (
    error &&
    (isRecoverableRpcFallbackError(error) ||
      isInvalidStateRpcError(error) ||
      isVacancyOrUnavailableRpcError(error))
  ) {
    const { data: reqData } = await client
      .from('requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();
    const requestRow = (reqData as WorkRequest | null) ?? null;

    let workPost: WorkPost | null = null;
    if (requestRow?.work_post_id) {
      const { data: postData } = await client
        .from('work_posts')
        .select('*')
        .eq('id', requestRow.work_post_id)
        .maybeSingle();
      workPost = (postData as WorkPost | null) ?? null;
    }

    if (shouldFallbackOnAcceptError({ error, requestRow, workPost })) {
      let lastUpdateErr: unknown = null;
      for (const statusCandidate of [
        'Accepted',
        'accepted',
        'approved',
        'hired',
        'confirmed',
        'active',
      ]) {
        const { data: updated, error: updErr } = await client
          .from('requests')
          .update({ status: statusCandidate })
          .eq('id', requestId)
          .select('*')
          .single();
        if (!updErr && updated) {
          if (workPost) {
            const nextFilled =
              (typeof workPost.filled_count === 'number' ? workPost.filled_count : 0) + 1;
            const reqCount =
              typeof workPost.workers_required === 'number' && workPost.workers_required > 0
                ? workPost.workers_required
                : 1;
            const postUpdate: Record<string, unknown> = { filled_count: nextFilled };
            if (nextFilled >= reqCount) {
              postUpdate.status =
                workPost.status === workPost.status.toLowerCase() ? 'filled' : 'Filled';
            }
            try {
              await client.from('work_posts').update(postUpdate).eq('id', workPost.id);
            } catch {
              // Best effort
            }
          }
          const normalized = normalizeWorkRequestRow(updated as WorkRequest);
          try {
            await client.from('notifications').insert({
              user_id: normalized.sender_id,
              request_id: normalized.id,
              notification_type: 'request_accepted',
              title: 'Request Accepted',
              message: 'Your work request was accepted. The assignment is now in Active Work.',
            });
          } catch {
            // Non-fatal
          }
          return normalized;
        }
        lastUpdateErr = updErr;
      }

      // If the legacy RPC specifically requires 'pending' and the row was 'applied'/'Request Sent', try normalizing to 'pending' and re-running the RPC
      if (
        requestRow &&
        ['applied', 'request sent', 'sent'].includes(String(requestRow.status).toLowerCase())
      ) {
        for (const pendingCandidate of ['pending', 'Pending']) {
          const { data: patched } = await client
            .from('requests')
            .update({ status: pendingCandidate })
            .eq('id', requestId)
            .select('id')
            .maybeSingle();
          if (patched) {
            const { data: retryData, error: retryErr } = await client.rpc('accept_work_request', {
              p_request_id: requestId,
            });
            if (!retryErr && retryData) {
              return normalizeWorkRequestRow(retryData as WorkRequest);
            }
          }
        }
      }

      if (lastUpdateErr && isDirectRequestMutationBlocked(lastUpdateErr)) {
        const legacyStatus = requestRow?.status ? String(requestRow.status) : 'legacy';
        throw buildSchemaSetupRequiredError(
          formatSchemaSetupDiagnostic(
            `accept_work_request rejected status "${legacyStatus}"`,
            error,
            lastUpdateErr
          )
        );
      }
    }
  }

  throw new Error(formatSupabaseError(error, 'Could not accept request.'));
}

export async function transitionRequestStatus(
  requestId: string,
  nextStatus: Exclude<RequestStatus, 'Request Sent' | 'Accepted'>,
  disputeReason?: string
): Promise<WorkRequest> {
  const client = requireSupabase();
  await ensureActiveSession();
  const { data, error } = await client.rpc('transition_request_status', {
    p_request_id: requestId,
    p_next_status: nextStatus,
    p_dispute_reason: disputeReason ?? null,
  });

  if (!error && data) {
    return normalizeWorkRequestRow(data as WorkRequest);
  }

  if (error && (isRecoverableRpcFallbackError(error) || isInvalidStateRpcError(error))) {
    let requestRow: WorkRequest | null = null;
    if (isInvalidStateRpcError(error)) {
      const { data: reqData } = await client
        .from('requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();
      requestRow = (reqData as WorkRequest | null) ?? null;
    }

    if (shouldFallbackOnTransitionError({ error, requestRow, nextStatus })) {
      const legacyCandidates =
        nextStatus === 'Rejected'
          ? ['Rejected', 'rejected', 'Cancelled', 'cancelled', 'Declined', 'declined']
          : nextStatus === 'Completed'
            ? ['Completed', 'completed', 'Confirmed', 'confirmed', 'Done', 'done']
            : nextStatus === 'Awaiting Confirmation'
              ? [
                  'Awaiting Confirmation',
                  'awaiting_confirmation',
                  'Completed — Awaiting Confirmation',
                  'completion_submitted',
                ]
              : nextStatus === 'Issue Reported'
                ? ['Issue Reported', 'issue_reported', 'Disputed', 'disputed']
                : ['In Progress', 'in_progress', 'Started', 'started', 'Active', 'active'];

      let lastUpdateErr: unknown = null;
      for (const statusCandidate of legacyCandidates) {
        const nowIso = new Date().toISOString();
        const initialPayload: Record<string, unknown> = {
          status: statusCandidate,
          ...(disputeReason ? { dispute_reason: disputeReason } : {}),
          ...(nextStatus === 'In Progress' ? { started_at: nowIso } : {}),
          ...(nextStatus === 'Awaiting Confirmation' ? { completion_submitted_at: nowIso } : {}),
          ...(nextStatus === 'Completed' ? { completed_at: nowIso } : {}),
          ...(nextStatus === 'Issue Reported' ? { issue_reported_at: nowIso } : {}),
        };
        const state = createAdaptiveMutationState({ initialPayload, kind: 'table' });

        for (let attempt = 0; attempt < 10; attempt++) {
          if (Object.keys(state.payload).length === 0) break;
          const { data: updated, error: updErr } = await client
            .from('requests')
            .update(state.payload)
            .eq('id', requestId)
            .select('*')
            .single();

          if (!updErr && updated) {
            return normalizeWorkRequestRow(updated as WorkRequest);
          }
          lastUpdateErr = updErr;
          if (!applyAdaptiveMutationFallback(state, updErr)) {
            break;
          }
        }
      }

      if (
        nextStatus === 'Rejected' &&
        requestRow &&
        ['applied', 'request sent', 'sent'].includes(String(requestRow.status).toLowerCase())
      ) {
        for (const pendingCandidate of ['pending', 'Pending']) {
          const { data: patched } = await client
            .from('requests')
            .update({ status: pendingCandidate })
            .eq('id', requestId)
            .select('id')
            .maybeSingle();
          if (patched) {
            const { data: retryData, error: retryErr } = await client.rpc(
              'transition_request_status',
              {
                p_request_id: requestId,
                p_next_status: nextStatus,
                p_dispute_reason: disputeReason ?? null,
              }
            );
            if (!retryErr && retryData) {
              return normalizeWorkRequestRow(retryData as WorkRequest);
            }
          }
        }
      }

      if (lastUpdateErr && isDirectRequestMutationBlocked(lastUpdateErr)) {
        const legacyStatus = requestRow?.status ? String(requestRow.status) : 'legacy';
        throw buildSchemaSetupRequiredError(
          formatSchemaSetupDiagnostic(
            `transition_request_status could not update from "${legacyStatus}" to "${nextStatus}"`,
            error,
            lastUpdateErr
          )
        );
      }
    }
  }

  throw new Error(formatSupabaseError(error, 'Could not update request status.'));
}

export async function getRequestContactDetails(requestId: string): Promise<ContactDetails> {
  const client = requireSupabase();
  await ensureActiveSession();
  const { data, error } = await client.rpc('get_request_contact_details', {
    p_request_id: requestId,
  });

  if (!error) {
    const row = Array.isArray(data) ? data[0] : data;
    if (row) {
      return row as ContactDetails;
    }
    throw new Error('Contact details are not available for this request.');
  }

  const errMsg =
    typeof error === 'object' && error !== null && 'message' in error
      ? String(error.message)
      : '';
  const lowerErr = errMsg.toLowerCase();

  if (
    isRecoverableRpcFallbackError(error) ||
    isInvalidStateRpcError(error) ||
    lowerErr.includes('contact_locked')
  ) {
    const { data: reqData } = await client
      .from('requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();
    const requestRow = (reqData as WorkRequest | null) ?? null;

    if (requestRow) {
      if (normalizeRequestStatus(requestRow.status) === 'Rejected') {
        throw new Error('Contact details are unavailable for rejected requests.');
      }

      const { data: authData } = await client.auth.getUser();
      const currentUserId = authData.user?.id ?? null;
      const otherUserId =
        currentUserId && currentUserId === requestRow.sender_id
          ? requestRow.receiver_id
          : currentUserId && currentUserId === requestRow.receiver_id
            ? requestRow.sender_id
            : null;

      if (
        currentUserId === requestRow.sender_id &&
        (requestRow.work_post_id || requestRow.worker_listing_id)
      ) {
        const ownerRes = await client.rpc('get_owner_contact_details', {
          p_work_post_id: requestRow.work_post_id ?? null,
          p_worker_listing_id: requestRow.worker_listing_id ?? null,
        });
        const ownerRow = Array.isArray(ownerRes.data) ? ownerRes.data[0] : ownerRes.data;
        if (!ownerRes.error && ownerRow) {
          return ownerRow as ContactDetails;
        }
      }

      if (otherUserId) {
        const [phonesRes, profilesMap] = await Promise.all([
          client.rpc('get_listing_contact_phones', { p_user_ids: [otherUserId] }),
          fetchPublicProfilesMap([otherUserId]).catch(() => ({} as Record<string, { display_name?: string }>)),
        ]);
        const phoneRow = Array.isArray(phonesRes.data)
          ? (phonesRes.data as Array<{ user_id?: string; phone?: string | null }>)[0]
          : null;
        if (!phonesRes.error && phoneRow?.phone) {
          return {
            participant_user_id: otherUserId,
            display_name: profilesMap[otherUserId]?.display_name || 'LOCAL JOB User',
            phone: phoneRow.phone,
            email: '',
          };
        }
      }

      throw buildSchemaSetupRequiredError(
        formatSchemaSetupDiagnostic(
          `get_request_contact_details restricted access for status "${requestRow.status}"`,
          error
        )
      );
    }
  }

  throw new Error(formatSupabaseError(error, 'Could not load participant contact details.'));
}

export async function getOwnerContactDetails(params: {
  workPostId?: string;
  workerListingId?: string;
}): Promise<ContactDetails> {
  const client = requireSupabase();
  await ensureActiveSession();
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

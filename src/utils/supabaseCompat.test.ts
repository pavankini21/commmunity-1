import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAdaptiveMutationFallback,
  createAdaptiveMutationState,
  extractMissingColumnName,
  extractNotNullColumnName,
  filterWorkPostsFallback,
  filterWorkersFallback,
  formatSchemaSetupDiagnostic,
  getLegacyNotNullFallback,
  isCheckConstraintViolation,
  isDirectRequestMutationBlocked,
  isInvalidStateRpcError,
  isMissingRpcFunctionError,
  isPermissionOrRlsError,
  isRecoverableRpcFallbackError,
  isSchemaQueryFallbackError,
  isVacancyOrUnavailableRpcError,
  isZeroRowsUpdateError,
  normalizeRequestStatus,
  normalizeWorkPostStatus,
  normalizeWorkerListingStatus,
  shouldFallbackOnAcceptError,
  shouldFallbackOnTransitionError,
  shouldTreatVacancyErrorAsSchemaMismatch,
} from './supabaseCompat';
import type { PublicProfile, WorkPost, WorkerListing } from '../types/database';

test('isCheckConstraintViolation detects work_posts_status_check and keyword filters', () => {
  const err = {
    code: '23514',
    message: 'new row for relation "work_posts" violates check constraint "work_posts_status_check"',
  };
  assert.equal(isCheckConstraintViolation(err), true);
  assert.equal(isCheckConstraintViolation(err, 'status'), true);
  assert.equal(isCheckConstraintViolation(err, 'schedule_type'), false);
});

test('extractMissingColumnName parses both PostgREST PGRST204 and Postgres 42703 errors', () => {
  assert.equal(
    extractMissingColumnName({
      code: 'PGRST204',
      message: "Could not find the 'cover_image_path' column of 'work_posts' in the schema cache",
    }),
    'cover_image_path'
  );
  assert.equal(
    extractMissingColumnName({
      code: '42703',
      message: 'column "available_from" of relation "worker_listings" does not exist',
    }),
    'available_from'
  );
  assert.equal(
    extractMissingColumnName({
      code: '42703',
      message: 'column work_posts.location does not exist',
    }),
    'location'
  );
  assert.equal(extractMissingColumnName({ code: '42501', message: 'permission denied' }), null);
});

test('isSchemaQueryFallbackError flags missing columns and filter parse errors', () => {
  assert.equal(
    isSchemaQueryFallbackError({ code: '42703', message: 'column "accepting_requests" does not exist' }),
    true
  );
  assert.equal(
    isSchemaQueryFallbackError({ code: 'PGRST100', message: 'failed to parse filter' }),
    true
  );
  assert.equal(isSchemaQueryFallbackError({ code: '42501', message: 'permission denied' }), false);
});

test('extractNotNullColumnName and getLegacyNotNullFallback handle retired required money columns', () => {
  const err = {
    code: '23502',
    message: 'null value in column "payment_amount_per_worker" of relation "work_posts" violates not-null constraint',
  };
  const col = extractNotNullColumnName(err);
  assert.equal(col, 'payment_amount_per_worker');
  assert.equal(getLegacyNotNullFallback(col!), 0);
  assert.equal(getLegacyNotNullFallback('currency_code'), 'INR');
  assert.equal(getLegacyNotNullFallback('payment_unit'), 'day');
});

test('adaptive mutation recovers from worker_listings_payment_unit_check without mutating status', () => {
  const state = createAdaptiveMutationState({
    kind: 'worker',
    initialPayload: {
      user_id: 'u1',
      occupation_title: 'Electrician',
      status: 'Active',
    },
  });

  // Legacy NOT NULL payment_unit fills 'day'
  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '23502',
      message: 'null value in column "payment_unit" violates not-null constraint',
    }),
    true
  );
  assert.equal(state.payload.payment_unit, 'day');

  // If DB requires e.g. 'hour' or 'per_day', cycles payment_unit without touching status
  for (let i = 0; i < 6; i++) {
    assert.equal(
      applyAdaptiveMutationFallback(state, {
        code: '23514',
        message: 'new row for relation "worker_listings" violates check constraint "worker_listings_payment_unit_check"',
      }),
      true
    );
  }
  assert.equal(state.payload.status, 'Active');
  assert.equal(state.payload.payment_unit, 'visit');
});

test('adaptive mutation recovers when status violates check AND is NOT NULL without default', () => {
  const state = createAdaptiveMutationState({
    kind: 'worker',
    initialPayload: {
      user_id: 'u1',
      occupation_title: 'Electrician',
      status: 'Active',
      availability_mode: 'scheduled',
      cover_image_path: null,
      available_from: '2026-12-10',
    },
  });

  // 1. Missing cover_image_path
  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: 'PGRST204',
      message: "Could not find the 'cover_image_path' column of 'worker_listings' in the schema cache",
    }),
    true
  );
  assert.equal('cover_image_path' in state.payload, false);

  // 2. Legacy NOT NULL expected_amount_per_worker
  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '23502',
      message: 'null value in column "expected_amount_per_worker" violates not-null constraint',
    }),
    true
  );
  assert.equal(state.payload.expected_amount_per_worker, 0);

  // 3. Legacy check constraint requiring > 0 on expected_amount_per_worker
  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '23514',
      message: 'violates check constraint "worker_listings_expected_amount_per_worker_check"',
    }),
    true
  );
  assert.equal(state.payload.expected_amount_per_worker, 1);

  // 4. Status check fails for 'Active' -> tries 'active' (not undefined first!)
  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '23514',
      message: 'violates check constraint "worker_listings_status_check"',
    }),
    true
  );
  assert.equal(state.payload.status, 'active');

  // 5. Even if status somehow triggers 23502 after undefined, it advances instead of breaking
  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '23502',
      message: 'null value in column "status" of relation "worker_listings" violates not-null constraint',
    }),
    true
  );
  assert.equal(state.payload.status, 'open');
});

test('filterWorkersFallback and filterWorkPostsFallback filter by visibility and search term', () => {
  const workers: WorkerListing[] = [
    {
      id: 'w1',
      user_id: 'me',
      trade_category: 'Plumbing',
      occupation_title: 'Plumber',
      skills: [],
      experience_years: 3,
      description: 'Pipe repair',
      service_city: 'Mangaluru',
      service_area: '',
      service_radius_km: 10,
      availability_mode: 'flexible',
      accepting_requests: true,
      available_from: '2026-12-10',
      cover_image_path: null,
      status: 'Active',
      created_at: '2026-12-05T10:00:00Z',
      updated_at: '2026-12-05T10:00:00Z',
    },
    {
      id: 'w2',
      user_id: 'other',
      trade_category: 'Electrical',
      occupation_title: 'Electrician',
      skills: [],
      experience_years: 5,
      description: 'House wiring expert',
      service_city: 'Udupi',
      service_area: '',
      service_radius_km: 10,
      availability_mode: 'flexible',
      accepting_requests: true,
      available_from: '2026-12-10',
      cover_image_path: null,
      status: 'Active',
      created_at: '2026-12-05T11:00:00Z',
      updated_at: '2026-12-05T11:00:00Z',
    },
  ];
  const profilesMap: Record<string, PublicProfile> = {
    other: {
      user_id: 'other',
      display_name: 'Ramesh',
      avatar_path: null,
      city: 'Udupi',
      locality: '',
      public_bio: '',
      verified_completed_count: 0,
      updated_at: '',
    },
  };

  assert.equal(filterWorkersFallback(workers, { currentUserId: 'me', q: 'Ramesh', profilesMap }).length, 1);
  assert.equal(filterWorkersFallback(workers, { currentUserId: 'me', q: 'Plumber', profilesMap }).length, 0);

  const jobs: WorkPost[] = [
    {
      id: 'j1',
      user_id: 'other',
      title: 'Fix Fan',
      description: 'Ceiling fan repair',
      trade_category: 'Electrical',
      required_skills: [],
      location: 'Kadri',
      city: 'Mangaluru',
      area: '',
      duration: '1 day',
      workers_required: 1,
      filled_count: 0,
      schedule_type: 'scheduled',
      start_at: '2026-12-10T12:00:00Z',
      end_at: null,
      cover_image_path: null,
      status: 'Open',
      created_at: '2026-12-05T10:00:00Z',
      updated_at: '2026-12-05T10:00:00Z',
    },
  ];
  assert.equal(filterWorkPostsFallback(jobs, { currentUserId: 'me', q: 'kadri' }).length, 1);
  assert.equal(filterWorkPostsFallback(jobs, { currentUserId: 'other', q: '' }).length, 0);
});

test('status normalization converts lowercase legacy statuses safely', () => {
  assert.equal(normalizeWorkPostStatus('open'), 'Open');
  assert.equal(normalizeWorkPostStatus('active'), 'Open');
  assert.equal(normalizeWorkPostStatus('in_progress'), 'In Progress');
  assert.equal(normalizeWorkPostStatus('canceled'), 'Cancelled');
  assert.equal(normalizeWorkerListingStatus('active'), 'Active');
  assert.equal(normalizeWorkerListingStatus('paused'), 'Inactive');
  assert.equal(normalizeRequestStatus('Pending'), 'Request Sent');
  assert.equal(normalizeRequestStatus('Confirmed'), 'Completed');
  assert.equal(normalizeRequestStatus('Cancelled'), 'Rejected');
});

test('isRecoverableRpcFallbackError distinguishes schema mismatch from business errors', () => {
  assert.equal(
    isRecoverableRpcFallbackError({ code: '42703', message: 'column "worker_id" does not exist' }),
    true
  );
  assert.equal(
    isRecoverableRpcFallbackError({ code: 'PGRST202', message: 'Could not find the function' }),
    true
  );
  assert.equal(
    isRecoverableRpcFallbackError({ code: 'P0001', message: 'SELF_REQUEST: You cannot send to yourself' }),
    false
  );
  assert.equal(
    isRecoverableRpcFallbackError({ code: '23505', message: 'duplicate key value violates unique constraint' }),
    false
  );
});

test('request adaptive mutation drops missing columns and falls back to Pending status', () => {
  const state = createAdaptiveMutationState({
    kind: 'request',
    initialPayload: {
      sender_id: 'u1',
      receiver_id: 'u2',
      worker_id: 'u2',
      hirer_id: 'u1',
      worker_listing_id: 'w1',
      message: 'Need a plumber',
      status: 'Request Sent',
    },
  });

  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '42703',
      message: 'column "worker_id" of relation "requests" does not exist',
    }),
    true
  );
  assert.equal('worker_id' in state.payload, false);

  assert.equal(
    applyAdaptiveMutationFallback(state, {
      code: '23514',
      message: 'new row for relation "requests" violates check constraint "requests_status_check"',
    }),
    true
  );
  assert.equal(state.payload.status, 'Pending');
});

test('shouldTreatVacancyErrorAsSchemaMismatch flags open/active legacy rows vs filled/closed rows', () => {
  assert.equal(
    shouldTreatVacancyErrorAsSchemaMismatch({
      workPost: { status: 'open' as unknown as WorkPost['status'], filled_count: 0, workers_required: 1 },
    }),
    true
  );
  assert.equal(
    shouldTreatVacancyErrorAsSchemaMismatch({
      workPost: { status: 'Open', filled_count: 1, workers_required: 1 },
    }),
    false
  );
  assert.equal(
    shouldTreatVacancyErrorAsSchemaMismatch({
      workPost: { status: 'Closed', filled_count: 0, workers_required: 1 },
    }),
    false
  );
  assert.equal(
    shouldTreatVacancyErrorAsSchemaMismatch({
      workerListing: { status: 'active' as unknown as WorkerListing['status'], accepting_requests: true },
    }),
    true
  );
  assert.equal(
    shouldTreatVacancyErrorAsSchemaMismatch({
      workerListing: { status: 'Inactive', accepting_requests: true },
    }),
    false
  );
});

test('shouldFallbackOnAcceptError and shouldFallbackOnTransitionError catch legacy status mismatches', () => {
  const invalidStateErr = { code: 'P0001', message: 'INVALID_STATE: Only Request Sent can be accepted' };
  const noVacancyErr = { code: 'P0001', message: 'NO_VACANCY: Work post is closed' };

  assert.equal(isInvalidStateRpcError(invalidStateErr), true);
  assert.equal(isVacancyOrUnavailableRpcError(noVacancyErr), true);
  assert.equal(isMissingRpcFunctionError({ code: 'PGRST202', message: 'Could not find the function' }), true);
  assert.equal(isPermissionOrRlsError({ code: '42501', message: 'new row violates row-level security policy' }), true);

  assert.equal(
    shouldFallbackOnAcceptError({
      error: invalidStateErr,
      requestRow: { status: 'Pending' as unknown as WorkPost['status'] & string } as { status: never },
      workPost: null,
    }),
    true
  );
  assert.equal(
    shouldFallbackOnAcceptError({
      error: noVacancyErr,
      requestRow: { status: 'Request Sent' },
      workPost: { status: 'open' as unknown as WorkPost['status'], filled_count: 0, workers_required: 1 },
    }),
    true
  );
  assert.equal(
    shouldFallbackOnAcceptError({
      error: noVacancyErr,
      requestRow: { status: 'Request Sent' },
      workPost: { status: 'Open', filled_count: 2, workers_required: 2 },
    }),
    false
  );

  assert.equal(
    shouldFallbackOnTransitionError({
      error: invalidStateErr,
      requestRow: { status: 'Pending' as never },
      nextStatus: 'Rejected',
    }),
    true
  );
  assert.equal(
    shouldFallbackOnTransitionError({
      error: invalidStateErr,
      requestRow: { status: 'Completed' },
      nextStatus: 'Rejected',
    }),
    false
  );
});

test('applied status and PGRST116 zero-row updates trigger clean fallback detection', () => {
  assert.equal(normalizeRequestStatus('applied'), 'Request Sent');
  assert.equal(normalizeRequestStatus('approved'), 'Accepted');
  assert.equal(normalizeRequestStatus('hired'), 'Accepted');
  assert.equal(normalizeRequestStatus('declined'), 'Rejected');

  const appliedInvalidErr = {
    code: 'P0001',
    message: 'INVALID_STATE: Only pending requests can be accepted (current status: applied).',
  };
  assert.equal(
    shouldFallbackOnAcceptError({
      error: appliedInvalidErr,
      requestRow: { status: 'applied' as never },
      workPost: null,
    }),
    true
  );
  assert.equal(
    shouldFallbackOnAcceptError({
      error: appliedInvalidErr,
      requestRow: null,
      workPost: null,
    }),
    true
  );

  const zeroRowsErr = {
    code: 'PGRST116',
    message: 'Cannot coerce the result to a single JSON object (contains 0 rows)',
  };
  assert.equal(isZeroRowsUpdateError(zeroRowsErr), true);
  assert.equal(isDirectRequestMutationBlocked(zeroRowsErr), true);
});

test('isVacancyOrUnavailableRpcError catches legacy unprefixed availability messages', () => {
  assert.equal(
    isVacancyOrUnavailableRpcError({ message: 'This job is not accepting applications' }),
    true
  );
  assert.equal(
    isVacancyOrUnavailableRpcError({ message: 'Worker is not available for requests' }),
    true
  );
  assert.equal(
    isVacancyOrUnavailableRpcError({ message: 'SELF_REQUEST: You cannot send a work request to yourself.' }),
    false
  );
});

test('isRecoverableRpcFallbackError never masks DUPLICATE_REQUEST and formatSchemaSetupDiagnostic preserves codes', () => {
  assert.equal(
    isRecoverableRpcFallbackError({
      code: 'P0001',
      message: 'DUPLICATE_REQUEST: You already have an active request for this work post.',
    }),
    false
  );

  const diag = formatSchemaSetupDiagnostic(
    'create_work_request failed',
    { code: '23502', message: 'null value in column "request_type" violates not-null constraint' },
    { code: '42501', message: 'new row violates row-level security policy for table "requests"' }
  );
  assert.match(diag, /RPC \[23502\]/);
  assert.match(diag, /request_type/);
  assert.match(diag, /Direct \[42501\]/);
});


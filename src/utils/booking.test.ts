import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAcceptJobApplication,
  findWorkerScheduleConflicts,
  getRemainingVacancies,
  hasTimeOverlap,
} from './booking';
import type { WorkRequest } from '../types/database';

test('hasTimeOverlap detects overlapping windows and allows back-to-back slots', () => {
  assert.equal(
    hasTimeOverlap(
      '2026-12-10T09:00:00Z',
      '2026-12-10T13:00:00Z',
      '2026-12-10T11:00:00Z',
      '2026-12-10T15:00:00Z'
    ),
    true
  );
  assert.equal(
    hasTimeOverlap(
      '2026-12-10T09:00:00Z',
      '2026-12-10T13:00:00Z',
      '2026-12-10T13:00:00Z',
      '2026-12-10T17:00:00Z'
    ),
    false
  );
});

test('findWorkerScheduleConflicts blocks overlapping booking across different trades of the same worker', () => {
  const workerId = 'worker-1';
  const requests: WorkRequest[] = [
    {
      id: 'req-electrician',
      sender_id: 'hirer-1',
      receiver_id: workerId,
      work_post_id: null,
      worker_listing_id: 'listing-electrician',
      message: 'Fix main panel',
      requested_start_at: '2026-12-12T09:00:00Z',
      requested_end_at: '2026-12-12T13:00:00Z',
      status: 'Accepted',
      dispute_reason: null,
      created_at: '2026-12-10T00:00:00Z',
      updated_at: '2026-12-10T00:00:00Z',
    },
  ];

  // Attempt to book the worker's plumber listing for overlapping slot 11 AM - 2 PM
  const conflicts = findWorkerScheduleConflicts(
    workerId,
    '2026-12-12T11:00:00Z',
    '2026-12-12T14:00:00Z',
    requests
  );
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].id, 'req-electrician');

  // Non-overlapping afternoon slot 2 PM - 5 PM has zero conflicts
  const noConflicts = findWorkerScheduleConflicts(
    workerId,
    '2026-12-12T14:00:00Z',
    '2026-12-12T17:00:00Z',
    requests
  );
  assert.equal(noConflicts.length, 0);
});

test('vacancy helpers enforce multi-worker limits accurately', () => {
  assert.equal(getRemainingVacancies(3, 2), 1);
  assert.equal(getRemainingVacancies(3, 3), 0);
  assert.equal(
    canAcceptJobApplication({ status: 'Open', workers_required: 3, filled_count: 2 }),
    true
  );
  assert.equal(
    canAcceptJobApplication({ status: 'Filled', workers_required: 3, filled_count: 3 }),
    false
  );
});

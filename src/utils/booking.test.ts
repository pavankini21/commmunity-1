import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAcceptJobApplication,
  findWorkerScheduleConflicts,
  getAllowedRequestActions,
  getHirerUserIdFromRequest,
  getRecentRequestsSummary,
  getRemainingVacancies,
  getWorkerUserIdFromRequest,
  hasTimeOverlap,
  isActiveWorkStatus,
  isWorkHistoryStatus,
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

  const conflicts = findWorkerScheduleConflicts(
    workerId,
    '2026-12-12T11:00:00Z',
    '2026-12-12T14:00:00Z',
    requests
  );
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].id, 'req-electrician');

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

test('7-status lifecycle role actions strictly enforce worker vs hirer permissions', () => {
  const baseReq: WorkRequest = {
    id: 'req-1',
    sender_id: 'worker-1',
    receiver_id: 'hirer-1',
    worker_id: 'worker-1',
    hirer_id: 'hirer-1',
    work_post_id: 'job-1',
    worker_listing_id: null,
    message: 'Available tomorrow',
    requested_start_at: null,
    requested_end_at: null,
    status: 'Request Sent',
    dispute_reason: null,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  };

  assert.equal(getWorkerUserIdFromRequest(baseReq), 'worker-1');
  assert.equal(getHirerUserIdFromRequest(baseReq), 'hirer-1');

  // Request Sent: only receiver (hirer) can accept/reject
  assert.deepEqual(getAllowedRequestActions(baseReq, 'hirer-1'), {
    canAccept: true,
    canReject: true,
    canStartWork: false,
    canMarkCompleted: false,
    canConfirmCompletion: false,
    canReportIssue: false,
  });
  assert.deepEqual(getAllowedRequestActions(baseReq, 'worker-1'), {
    canAccept: false,
    canReject: false,
    canStartWork: false,
    canMarkCompleted: false,
    canConfirmCompletion: false,
    canReportIssue: false,
  });

  // Accepted: only worker can Start Work
  const acceptedReq = { ...baseReq, status: 'Accepted' as const };
  assert.equal(getAllowedRequestActions(acceptedReq, 'worker-1').canStartWork, true);
  assert.equal(getAllowedRequestActions(acceptedReq, 'hirer-1').canStartWork, false);

  // In Progress: only worker can Mark as Completed; only hirer can Report Issue
  const progressReq = { ...baseReq, status: 'In Progress' as const };
  assert.equal(getAllowedRequestActions(progressReq, 'worker-1').canMarkCompleted, true);
  assert.equal(getAllowedRequestActions(progressReq, 'hirer-1').canMarkCompleted, false);
  assert.equal(getAllowedRequestActions(progressReq, 'hirer-1').canReportIssue, true);
  assert.equal(getAllowedRequestActions(progressReq, 'worker-1').canReportIssue, false);

  // Awaiting Confirmation: only hirer can Confirm Completion or Report Issue
  const awaitingReq = { ...baseReq, status: 'Awaiting Confirmation' as const };
  assert.equal(getAllowedRequestActions(awaitingReq, 'hirer-1').canConfirmCompletion, true);
  assert.equal(getAllowedRequestActions(awaitingReq, 'hirer-1').canReportIssue, true);
  assert.equal(getAllowedRequestActions(awaitingReq, 'worker-1').canConfirmCompletion, false);

  // Issue Reported: hirer can resolve by confirming completion
  const issueReq = { ...baseReq, status: 'Issue Reported' as const };
  assert.equal(getAllowedRequestActions(issueReq, 'hirer-1').canConfirmCompletion, true);
});

test('Active Work vs Work History filters and recent requests sorting work cleanly', () => {
  assert.equal(isActiveWorkStatus('Accepted'), true);
  assert.equal(isActiveWorkStatus('In Progress'), true);
  assert.equal(isActiveWorkStatus('Awaiting Confirmation'), true);
  assert.equal(isActiveWorkStatus('Issue Reported'), true);
  assert.equal(isActiveWorkStatus('Request Sent'), false);
  assert.equal(isActiveWorkStatus('Completed'), false);

  assert.equal(isWorkHistoryStatus('Completed'), true);
  assert.equal(isWorkHistoryStatus('Rejected'), true);
  assert.equal(isWorkHistoryStatus('Issue Reported'), true);
  assert.equal(isWorkHistoryStatus('In Progress'), false);

  const items = [
    { id: 'old', created_at: '2026-12-01T10:00:00Z' },
    { id: 'newest', created_at: '2026-12-04T10:00:00Z' },
    { id: 'mid', created_at: '2026-12-02T10:00:00Z' },
    { id: 'recent', created_at: '2026-12-03T10:00:00Z' },
  ];
  assert.deepEqual(
    getRecentRequestsSummary(items, 3).map((i) => i.id),
    ['newest', 'recent', 'mid']
  );
});

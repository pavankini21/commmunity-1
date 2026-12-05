import type { RequestStatus, WorkPost, WorkRequest } from '../types/database';

const ACTIVE_BOOKING_STATUSES: ReadonlySet<RequestStatus> = new Set([
  'Accepted',
  'In Progress',
  'Completed — Awaiting Confirmation',
]);

export function hasTimeOverlap(
  aStartIso: string | null | undefined,
  aEndIso: string | null | undefined,
  bStartIso: string | null | undefined,
  bEndIso: string | null | undefined
): boolean {
  if (!aStartIso || !aEndIso || !bStartIso || !bEndIso) {
    return false;
  }
  const aStart = Date.parse(aStartIso);
  const aEnd = Date.parse(aEndIso);
  const bStart = Date.parse(bStartIso);
  const bEnd = Date.parse(bEndIso);

  if (Number.isNaN(aStart) || Number.isNaN(aEnd) || Number.isNaN(bStart) || Number.isNaN(bEnd)) {
    return false;
  }
  if (aEnd <= aStart || bEnd <= bStart) {
    return false;
  }

  return aStart < bEnd && aEnd > bStart;
}

export function getWorkerUserIdFromRequest(req: Pick<WorkRequest, 'sender_id' | 'receiver_id' | 'work_post_id' | 'worker_listing_id'>): string {
  // When applying to a job post, the sender is the worker.
  // When hired via a worker listing, the receiver is the worker.
  return req.work_post_id !== null ? req.sender_id : req.receiver_id;
}

export function findWorkerScheduleConflicts(
  workerUserId: string,
  candidateStartIso: string | null | undefined,
  candidateEndIso: string | null | undefined,
  allRequests: ReadonlyArray<WorkRequest>,
  excludeRequestId?: string
): WorkRequest[] {
  if (!candidateStartIso || !candidateEndIso) {
    return [];
  }

  return allRequests.filter((req) => {
    if (excludeRequestId && req.id === excludeRequestId) {
      return false;
    }
    if (!ACTIVE_BOOKING_STATUSES.has(req.status)) {
      return false;
    }
    const assignedWorkerId = getWorkerUserIdFromRequest(req);
    if (assignedWorkerId !== workerUserId) {
      return false;
    }
    const existingStart = req.requested_start_at ?? req.work_post?.start_at ?? null;
    const existingEnd = req.requested_end_at ?? req.work_post?.end_at ?? null;
    return hasTimeOverlap(candidateStartIso, candidateEndIso, existingStart, existingEnd);
  });
}

export function getRemainingVacancies(workersRequired: number, filledCount: number): number {
  return Math.max(0, workersRequired - filledCount);
}

export function canAcceptJobApplication(
  job: Pick<WorkPost, 'status' | 'workers_required' | 'filled_count'>
): boolean {
  return job.status === 'Open' && job.filled_count < job.workers_required;
}

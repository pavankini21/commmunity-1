import type { RequestStatus, WorkPost, WorkRequest } from '../types/database';

const ACTIVE_BOOKING_STATUSES: ReadonlySet<RequestStatus> = new Set([
  'Accepted',
  'In Progress',
  'Awaiting Confirmation',
]);

const ACTIVE_WORK_STATUSES: ReadonlySet<RequestStatus> = new Set([
  'Accepted',
  'In Progress',
  'Awaiting Confirmation',
  'Issue Reported',
]);

const WORK_HISTORY_STATUSES: ReadonlySet<RequestStatus> = new Set([
  'Completed',
  'Rejected',
  'Issue Reported',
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

export function getWorkerUserIdFromRequest(
  req: Pick<WorkRequest, 'sender_id' | 'receiver_id' | 'worker_id' | 'work_post_id' | 'worker_listing_id'>
): string {
  if (req.worker_id) return req.worker_id;
  return req.work_post_id !== null ? req.sender_id : req.receiver_id;
}

export function getHirerUserIdFromRequest(
  req: Pick<WorkRequest, 'sender_id' | 'receiver_id' | 'hirer_id' | 'work_post_id' | 'worker_listing_id'>
): string {
  if (req.hirer_id) return req.hirer_id;
  return req.work_post_id !== null ? req.receiver_id : req.sender_id;
}

export function isActiveWorkStatus(status: RequestStatus): boolean {
  return ACTIVE_WORK_STATUSES.has(status);
}

export function isWorkHistoryStatus(status: RequestStatus): boolean {
  return WORK_HISTORY_STATUSES.has(status);
}

export function getAllowedRequestActions(
  req: Pick<
    WorkRequest,
    'status' | 'sender_id' | 'receiver_id' | 'worker_id' | 'hirer_id' | 'work_post_id' | 'worker_listing_id'
  >,
  currentUserId: string
): {
  canAccept: boolean;
  canReject: boolean;
  canStartWork: boolean;
  canMarkCompleted: boolean;
  canConfirmCompletion: boolean;
  canReportIssue: boolean;
} {
  const isReceiver = req.receiver_id === currentUserId;
  const workerId = getWorkerUserIdFromRequest(req);
  const hirerId = getHirerUserIdFromRequest(req);
  const isWorker = workerId === currentUserId;
  const isHirer = hirerId === currentUserId;

  return {
    canAccept: req.status === 'Request Sent' && isReceiver,
    canReject: req.status === 'Request Sent' && isReceiver,
    canStartWork: req.status === 'Accepted' && isWorker,
    canMarkCompleted: req.status === 'In Progress' && isWorker,
    canConfirmCompletion:
      (req.status === 'Awaiting Confirmation' || req.status === 'Issue Reported') && isHirer,
    canReportIssue:
      (req.status === 'In Progress' || req.status === 'Awaiting Confirmation') && isHirer,
  };
}

export function getRecentRequestsSummary<T extends Pick<WorkRequest, 'created_at'>>(
  requests: ReadonlyArray<T>,
  limit = 3
): T[] {
  return [...requests]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, limit);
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

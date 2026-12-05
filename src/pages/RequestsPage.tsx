import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Calendar, Check, Mail, Phone, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  acceptWorkRequest,
  getMyRequests,
  getRequestContactDetails,
  transitionRequestStatus,
} from '../services/requestService';
import type { ContactDetails, RequestStatus, WorkRequest } from '../types/database';
import { findWorkerScheduleConflicts, getWorkerUserIdFromRequest } from '../utils/booking';
import { formatEstimatedTotal, formatPerWorkerRate } from '../utils/payment';
import { formatSupabaseError } from '../lib/errors';
import { StatusTag } from '../components/StatusTag';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

const CONTACT_ELIGIBLE_STATUSES = new Set<RequestStatus>([
  'Accepted',
  'In Progress',
  'Completed — Awaiting Confirmation',
  'Confirmed',
  'Disputed',
]);

export function RequestsPage() {
  const { user, refreshNotificationsCount } = useAuth();
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const highlightedId = searchParams.get('requestId');

  const [tab, setTab] = useState<'received' | 'sent'>('received');
  const [requests, setRequests] = useState<WorkRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Revealed contact cache keyed by request ID
  const [contactsByReq, setContactsByReq] = useState<Record<string, ContactDetails>>({});
  const [contactLoadingId, setContactLoadingId] = useState<string | null>(null);

  // Dispute modal
  const [disputeTarget, setDisputeTarget] = useState<WorkRequest | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const loadRequests = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const list = await getMyRequests(user.id);
      setRequests(list);
      if (highlightedId) {
        const match = list.find((r) => r.id === highlightedId);
        if (match) {
          setTab(match.receiver_id === user.id ? 'received' : 'sent');
        }
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load your requests.'));
    } finally {
      setLoading(false);
    }
  }, [user, highlightedId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleAccept = async (req: WorkRequest) => {
    if (busyId) return;
    setBusyId(req.id);
    setError(null);
    setFeedback(null);
    try {
      await acceptWorkRequest(req.id);
      setFeedback('Request accepted. Contact details are now unlocked for both participants.');
      await loadRequests();
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not accept request.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleTransition = async (
    reqId: string,
    nextStatus: Exclude<RequestStatus, 'Pending' | 'Accepted'>,
    reason?: string
  ) => {
    if (busyId) return;
    setBusyId(reqId);
    setError(null);
    setFeedback(null);
    try {
      await transitionRequestStatus(reqId, nextStatus, reason);
      setFeedback(`Request updated to "${nextStatus}".`);
      setDisputeTarget(null);
      setDisputeReason('');
      await loadRequests();
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not update request status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevealContact = async (reqId: string) => {
    if (contactLoadingId) return;
    setContactLoadingId(reqId);
    setError(null);
    try {
      const details = await getRequestContactDetails(reqId);
      setContactsByReq((prev) => ({ ...prev, [reqId]: details }));
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load contact details.'));
    } finally {
      setContactLoadingId(null);
    }
  };

  const visibleList = requests.filter((r) =>
    tab === 'received' ? r.receiver_id === user?.id : r.sender_id === user?.id
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          {t('requests_title')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t('requests_subtitle')}</p>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div role="tablist" aria-label="Request direction" className="inline-flex rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'received'}
            onClick={() => setTab('received')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'received'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_received_requests')} (
            {requests.filter((r) => r.receiver_id === user?.id).length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sent'}
            onClick={() => setTab('sent')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'sent'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_sent_requests')} ({requests.filter((r) => r.sender_id === user?.id).length})
          </button>
        </div>
      </div>

      {feedback && (
        <div className="mt-5">
          <SuccessBanner message={feedback} />
        </div>
      )}

      {error && (
        <div className="mt-5">
          <ErrorBanner message={error} onRetry={() => void loadRequests()} />
        </div>
      )}

      <div className="mt-6 space-y-4">
        {loading ? (
          <LoadingCards count={3} />
        ) : visibleList.length === 0 ? (
          <EmptyState
            title={
              tab === 'received' ? 'No received requests yet' : 'No sent requests yet'
            }
            description={
              tab === 'received'
                ? 'Applications to your job posts and hiring requests for your trade listings will appear here.'
                : 'Applications you send for open jobs and requests you send to workers will appear here.'
            }
          />
        ) : (
          visibleList.map((req) => {
            const isReceiver = req.receiver_id === user?.id;
            const isSender = req.sender_id === user?.id;
            const workerId = getWorkerUserIdFromRequest(req);
            const isWorker = user?.id === workerId;
            const isHirer = !isWorker;

            const counterparty = isReceiver ? req.sender_profile : req.receiver_profile;
            const targetTitle = req.work_post
              ? req.work_post.title
              : req.worker_listing
                ? `${req.worker_listing.trade_category} — ${req.worker_listing.occupation_title}`
                : 'Work Request';

            const startIso = req.requested_start_at ?? req.work_post?.start_at ?? null;
            const endIso = req.requested_end_at ?? req.work_post?.end_at ?? null;

            const previewConflicts =
              req.status === 'Pending' && isReceiver
                ? findWorkerScheduleConflicts(workerId, startIso, endIso, requests, req.id)
                : [];

            const contact = contactsByReq[req.id];
            const canRevealContact = CONTACT_ELIGIBLE_STATUSES.has(req.status);
            const isHighlighted = highlightedId === req.id;

            return (
              <article
                key={req.id}
                className={`rounded-xl border bg-white p-5 ${
                  isHighlighted ? 'border-[#1D4ED8] ring-2 ring-blue-100' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-slate-500">
                      <span className="font-semibold text-[#1D4ED8]">
                        {req.work_post ? 'Job Application' : 'Direct Hiring Request'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isReceiver ? 'From' : 'To'}:{' '}
                        <strong className="text-[#0F172A]">
                          {counterparty?.display_name ?? 'LOCAL JOB User'}
                        </strong>
                      </span>
                      {counterparty?.city && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{counterparty.city}</span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-1 font-display text-lg font-bold text-[#0F172A]">
                      {targetTitle}
                    </h2>
                  </div>

                  <StatusTag status={req.status} />
                </div>

                {/* Payment summary */}
                {req.work_post && (
                  <p className="mt-2 text-xs font-semibold text-slate-700 tabular-nums">
                    {formatPerWorkerRate(
                      req.work_post.payment_amount_per_worker,
                      req.work_post.payment_unit
                    )}{' '}
                    ·{' '}
                    {formatEstimatedTotal(
                      req.work_post.payment_amount_per_worker,
                      req.work_post.workers_required,
                      req.work_post.payment_unit
                    )}
                  </p>
                )}
                {req.worker_listing && (
                  <p className="mt-2 text-xs font-semibold text-slate-700 tabular-nums">
                    {formatPerWorkerRate(
                      req.worker_listing.expected_amount_per_worker,
                      req.worker_listing.payment_unit
                    )}
                  </p>
                )}

                {req.message && (
                  <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                    {req.message}
                  </p>
                )}

                {startIso && endIso && (
                  <p className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>
                      Scheduled:{' '}
                      {new Date(startIso).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}{' '}
                      to{' '}
                      {new Date(endIso).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </p>
                )}

                {previewConflicts.length > 0 && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                    <span>
                      Schedule conflict warning: The worker already has an overlapping accepted assignment during this time window. Accepting will be blocked to prevent double-booking.
                    </span>
                  </div>
                )}

                {req.status === 'Disputed' && req.dispute_reason && (
                  <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <strong>Reported issue:</strong> {req.dispute_reason}
                  </div>
                )}

                {/* Revealed Contact Details Box */}
                {contact && (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                    <p className="font-semibold">
                      Contact Details Unlocked for {contact.display_name}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5 font-mono">
                        <Phone className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        {contact.phone || 'Not provided'}
                      </span>
                      {contact.email && (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                          {contact.email}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3">
                  {req.status === 'Pending' && isReceiver && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleAccept(req)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Accept
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleTransition(req.id, 'Rejected')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Reject
                      </button>
                    </>
                  )}

                  {req.status === 'Pending' && isSender && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => void handleTransition(req.id, 'Cancelled')}
                      className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      Withdraw Request
                    </button>
                  )}

                  {req.status === 'Accepted' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleTransition(req.id, 'In Progress')}
                        className="h-9 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                      >
                        Mark Work Started
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleTransition(req.id, 'Cancelled')}
                        className="h-9 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                      >
                        Cancel Assignment
                      </button>
                    </>
                  )}

                  {req.status === 'In Progress' && isWorker && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() =>
                        void handleTransition(req.id, 'Completed — Awaiting Confirmation')
                      }
                      className="h-9 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                    >
                      Mark Work Completed
                    </button>
                  )}

                  {req.status === 'Completed — Awaiting Confirmation' && isHirer && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleTransition(req.id, 'Confirmed')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Confirm Completion
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => {
                          setDisputeTarget(req);
                          setDisputeReason('');
                        }}
                        className="h-9 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                      >
                        Report Issue
                      </button>
                    </>
                  )}

                  {req.status === 'In Progress' && isHirer && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => {
                        setDisputeTarget(req);
                        setDisputeReason('');
                      }}
                      className="h-9 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Report Issue
                    </button>
                  )}

                  {canRevealContact && !contact && (
                    <button
                      type="button"
                      disabled={contactLoadingId === req.id}
                      onClick={() => void handleRevealContact(req.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Phone className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      {contactLoadingId === req.id
                        ? 'Loading contact...'
                        : 'Reveal Contact Details'}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Dispute / Issue Modal */}
      {disputeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispute-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="dispute-modal-title" className="font-display text-lg font-bold text-[#0F172A]">
              Report Completion Issue
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Describe what needs to be reviewed. Disputed assignments are excluded from verified completion counts.
            </p>
            <textarea
              rows={3}
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Explain the issue clearly (minimum 5 characters)..."
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDisputeTarget(null)}
                className="h-9 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === disputeTarget.id || disputeReason.trim().length < 5}
                onClick={() =>
                  void handleTransition(disputeTarget.id, 'Disputed', disputeReason.trim())
                }
                className="h-9 rounded-lg bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
              >
                Submit Dispute
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

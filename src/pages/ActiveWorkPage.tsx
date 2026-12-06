import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Mail,
  Phone,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  getMyRequests,
  getRequestContactDetails,
  transitionRequestStatus,
} from '../services/requestService';
import type { ContactDetails, RequestStatus, WorkRequest } from '../types/database';
import {
  getAllowedRequestActions,
  getWorkerUserIdFromRequest,
  isActiveWorkStatus,
} from '../utils/booking';
import { formatSupabaseError } from '../lib/errors';
import { StatusTag } from '../components/StatusTag';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

export function ActiveWorkPage() {
  const { user, refreshNotificationsCount } = useAuth();
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const highlightedId = searchParams.get('requestId');

  const [roleFilter, setRoleFilter] = useState<'all' | 'worker' | 'hirer'>('all');
  const [requests, setRequests] = useState<WorkRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [contactsByReq, setContactsByReq] = useState<Record<string, ContactDetails>>({});
  const [contactLoadingId, setContactLoadingId] = useState<string | null>(null);

  const [issueTarget, setIssueTarget] = useState<WorkRequest | null>(null);
  const [issueReason, setIssueReason] = useState('');

  const loadActiveWork = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const list = await getMyRequests(user.id);
      setRequests(list.filter((r) => isActiveWorkStatus(r.status)));
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load active work assignments.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadActiveWork();
  }, [loadActiveWork]);

  const handleTransition = async (
    reqId: string,
    nextStatus: Exclude<RequestStatus, 'Request Sent' | 'Accepted'>,
    reason?: string
  ) => {
    if (busyId) return;
    setBusyId(reqId);
    setError(null);
    setFeedback(null);
    try {
      await transitionRequestStatus(reqId, nextStatus, reason);
      setFeedback(`Work status updated to "${nextStatus}".`);
      setIssueTarget(null);
      setIssueReason('');
      await loadActiveWork();
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not update work status.'));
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

  const visibleList = requests.filter((req) => {
    if (!user || roleFilter === 'all') return true;
    const isWorker = getWorkerUserIdFromRequest(req) === user.id;
    return roleFilter === 'worker' ? isWorker : !isWorker;
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          {t('active_work_title')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t('active_work_subtitle')}</p>
      </div>

      {/* Role Filter */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div role="tablist" aria-label="Filter active work by role" className="inline-flex rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={roleFilter === 'all'}
            onClick={() => setRoleFilter('all')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              roleFilter === 'all'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            All Active ({requests.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={roleFilter === 'worker'}
            onClick={() => setRoleFilter('worker')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              roleFilter === 'worker'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Work I&apos;m Doing
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={roleFilter === 'hirer'}
            onClick={() => setRoleFilter('hirer')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              roleFilter === 'hirer'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Workers I Hired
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
          <ErrorBanner message={error} onRetry={() => void loadActiveWork()} />
        </div>
      )}

      <div className="mt-6 space-y-4">
        {loading ? (
          <LoadingCards count={3} />
        ) : visibleList.length === 0 ? (
          <EmptyState
            title="No active work assignments"
            description="Accepted requests appear here so workers can start and complete jobs and hirers can confirm completion."
          />
        ) : (
          visibleList.map((req) => {
            const isReceiver = req.receiver_id === user?.id;
            const workerId = getWorkerUserIdFromRequest(req);
            const isWorker = user?.id === workerId;
            const counterparty = isReceiver ? req.sender_profile : req.receiver_profile;
            const targetTitle = req.work_post
              ? req.work_post.title
              : req.worker_listing
                ? `${req.worker_listing.trade_category} — ${req.worker_listing.occupation_title}`
                : 'Active Assignment';
            const actions = user ? getAllowedRequestActions(req, user.id) : null;
            const contact = contactsByReq[req.id];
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
                        {isWorker ? 'Assigned Worker' : 'Hirer'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isWorker ? 'Hirer' : 'Worker'}:{' '}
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

                {req.message && (
                  <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                    {req.message}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Accepted / Created:{' '}
                    {new Date(req.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                  </span>
                  {req.started_at && (
                    <span>
                      Started:{' '}
                      {new Date(req.started_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  )}
                  {req.completion_submitted_at && (
                    <span>
                      Completion Submitted:{' '}
                      {new Date(req.completion_submitted_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  )}
                </div>

                {req.status === 'Issue Reported' && req.dispute_reason && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Issue Reported (Pending Resolution)</p>
                      <p className="mt-0.5">{req.dispute_reason}</p>
                    </div>
                  </div>
                )}

                {contact && (
                  <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-[#0F172A]">
                    <p className="font-semibold">Contact Details — {contact.display_name}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5 font-mono">
                        <Phone className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                        {contact.phone || 'Not provided'}
                      </span>
                      {contact.email && (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                          {contact.email}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3">
                  {actions?.canStartWork && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => void handleTransition(req.id, 'In Progress')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Start Work
                    </button>
                  )}

                  {actions?.canMarkCompleted && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => void handleTransition(req.id, 'Awaiting Confirmation')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Mark as Completed
                    </button>
                  )}

                  {actions?.canConfirmCompletion && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => void handleTransition(req.id, 'Completed')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      {req.status === 'Issue Reported' ? 'Resolve & Confirm Completion' : 'Confirm Completion'}
                    </button>
                  )}

                  {actions?.canReportIssue && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => {
                        setIssueTarget(req);
                        setIssueReason('');
                      }}
                      className="h-9 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Report an Issue
                    </button>
                  )}

                  {!contact && (
                    <button
                      type="button"
                      disabled={contactLoadingId === req.id}
                      onClick={() => void handleRevealContact(req.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Phone className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      {contactLoadingId === req.id ? 'Loading...' : t('btn_contact')}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Report Issue Modal */}
      {issueTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="issue-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="issue-modal-title" className="font-display text-lg font-bold text-[#0F172A]">
              Report an Issue
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Describe what still needs attention. The worker will be notified and the assignment remains available for resolution.
            </p>
            <textarea
              rows={3}
              value={issueReason}
              onChange={(e) => setIssueReason(e.target.value)}
              placeholder="Explain the issue clearly (minimum 5 characters)..."
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIssueTarget(null)}
                className="h-9 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === issueTarget.id || issueReason.trim().length < 5}
                onClick={() =>
                  void handleTransition(issueTarget.id, 'Issue Reported', issueReason.trim())
                }
                className="h-9 rounded-lg bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
              >
                Submit Issue Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

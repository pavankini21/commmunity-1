import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Calendar, Mail, Phone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getMyRequests, getRequestContactDetails } from '../services/requestService';
import type { ContactDetails, RequestStatus, WorkRequest } from '../types/database';
import { getWorkerUserIdFromRequest, isWorkHistoryStatus } from '../utils/booking';
import { formatSupabaseError } from '../lib/errors';
import { StatusTag } from '../components/StatusTag';
import { EmptyState, ErrorBanner, LoadingCards } from '../components/StateFeedback';

export function WorkHistoryPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const highlightedId = searchParams.get('requestId');

  const [statusFilter, setStatusFilter] = useState<
    'all' | Extract<RequestStatus, 'Completed' | 'Rejected' | 'Issue Reported'>
  >('all');
  const [historyItems, setHistoryItems] = useState<WorkRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [contactsByReq, setContactsByReq] = useState<Record<string, ContactDetails>>({});
  const [contactLoadingId, setContactLoadingId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const list = await getMyRequests(user.id);
      setHistoryItems(list.filter((r) => isWorkHistoryStatus(r.status)));
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load work history.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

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

  const visibleList =
    statusFilter === 'all'
      ? historyItems
      : historyItems.filter((item) => item.status === statusFilter);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          {t('work_history_title')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t('work_history_subtitle')}</p>
      </div>

      {/* Status Filter */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div role="tablist" aria-label="Work history status filter" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">
          {(
            [
              { key: 'all', label: `All (${historyItems.length})` },
              {
                key: 'Completed',
                label: `Completed (${historyItems.filter((i) => i.status === 'Completed').length})`,
              },
              {
                key: 'Rejected',
                label: `Rejected (${historyItems.filter((i) => i.status === 'Rejected').length})`,
              },
              {
                key: 'Issue Reported',
                label: `Issue Reported (${historyItems.filter((i) => i.status === 'Issue Reported').length})`,
              },
            ] as const
          ).map((tabOption) => (
            <button
              key={tabOption.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tabOption.key}
              onClick={() => setStatusFilter(tabOption.key)}
              className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                statusFilter === tabOption.key
                  ? 'bg-white text-[#1D4ED8] shadow-sm'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              {tabOption.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-5">
          <ErrorBanner message={error} onRetry={() => void loadHistory()} />
        </div>
      )}

      <div className="mt-6 space-y-4">
        {loading ? (
          <LoadingCards count={3} />
        ) : visibleList.length === 0 ? (
          <EmptyState
            title="No work history records yet"
            description="Completed, rejected, and issue-reported assignments will be archived here automatically."
          />
        ) : (
          visibleList.map((req) => {
            const isReceiver = req.receiver_id === user?.id;
            const isWorker = user ? getWorkerUserIdFromRequest(req) === user.id : false;
            const counterparty = isReceiver ? req.sender_profile : req.receiver_profile;
            const targetTitle = req.work_post
              ? req.work_post.title
              : req.worker_listing
                ? `${req.worker_listing.trade_category} — ${req.worker_listing.occupation_title}`
                : 'Work Record';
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
                        {isWorker ? 'As Worker' : 'As Hirer'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        With:{' '}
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
                    Requested:{' '}
                    {new Date(req.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                  </span>
                  {req.started_at && (
                    <span>
                      Started:{' '}
                      {new Date(req.started_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                    </span>
                  )}
                  {req.completed_at && (
                    <span>
                      Completed:{' '}
                      {new Date(req.completed_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                    </span>
                  )}
                  {req.issue_reported_at && (
                    <span>
                      Issue Reported:{' '}
                      {new Date(req.issue_reported_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                    </span>
                  )}
                </div>

                {req.dispute_reason && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                    <span>
                      <strong>Issue Details:</strong> {req.dispute_reason}
                    </span>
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

                {req.status !== 'Rejected' && !contact && (
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      disabled={contactLoadingId === req.id}
                      onClick={() => void handleRevealContact(req.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Phone className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      {contactLoadingId === req.id ? 'Loading...' : t('btn_contact')}
                    </button>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

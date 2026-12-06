import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MapPin, Phone, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { ContactDetails, WorkPost } from '../types/database';
import { searchOpenJobs } from '../services/jobService';
import { createWorkRequest, getOwnerContactDetails } from '../services/requestService';
import { formatReadableDate } from '../utils/dates';
import { formatSupabaseError, isSchemaSetupError } from '../lib/errors';
import { isMissingRpcFunctionError } from '../utils/supabaseCompat';
import { WorkPostFormModal } from '../features/jobs/WorkPostFormModal';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

function formatWorkLocation(job: WorkPost): string {
  const parts = [job.location, job.area, job.city]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique.join(', ') || 'Location not specified';
}

function toTelHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export function FindWorkPage() {
  const { user, publicProfile } = useAuth();
  const { t } = useLanguage();

  const [searchQuery, setSearchQuery] = useState('');
  const [jobs, setJobs] = useState<WorkPost[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ReactNode | null>(null);

  const [showPostModal, setShowPostModal] = useState(false);

  // Contact & Work Request Modal
  const [contactTarget, setContactTarget] = useState<WorkPost | null>(null);
  const [contactDetails, setContactDetails] = useState<ContactDetails | null>(null);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactRpcUnavailable, setContactRpcUnavailable] = useState(false);
  const [requestMessage, setRequestMessage] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const loadJobs = useCallback(
    async (targetPage: number, append: boolean, qOverride?: string) => {
      if (!user) return;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const result = await searchOpenJobs({
          filters: { q: qOverride !== undefined ? qOverride : searchQuery },
          tab: 'all',
          currentUserId: user.id,
          myListings: [],
          page: targetPage,
          pageSize: 12,
        });

        setJobs((prev) => (append ? [...prev, ...result.items] : result.items));
        setHasMore(result.hasMore);
        setPage(targetPage);
      } catch (err) {
        setError(formatSupabaseError(err, 'Could not load open work posts.'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [user, searchQuery]
  );

  useEffect(() => {
    void loadJobs(0, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadJobs(0, false, searchQuery);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    void loadJobs(0, false, '');
  };

  const handleOpenContact = async (job: WorkPost) => {
    setContactTarget(job);
    setContactDetails(
      job.contact_phone
        ? {
            participant_user_id: job.user_id,
            display_name: '',
            phone: job.contact_phone,
            email: '',
          }
        : null
    );
    setContactError(null);
    setContactRpcUnavailable(false);
    setRequestMessage('');
    setRequestError(null);
    setContactLoading(!job.contact_phone);
    try {
      const details = await getOwnerContactDetails({ workPostId: job.id });
      setContactDetails({
        ...details,
        phone: details.phone || job.contact_phone || '',
      });
    } catch (err) {
      if (!job.contact_phone) {
        if (isSchemaSetupError(err) || isMissingRpcFunctionError(err)) {
          setContactRpcUnavailable(true);
        } else {
          setContactError(formatSupabaseError(err, 'Could not load saved contact number.'));
        }
      }
    } finally {
      setContactLoading(false);
    }
  };

  const handleSendWorkRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!contactTarget || requestSubmitting) return;
    setRequestError(null);
    setRequestSubmitting(true);
    try {
      await createWorkRequest({
        workPostId: contactTarget.id,
        message: requestMessage.trim(),
        requestedStartAt: contactTarget.start_at,
        requestedEndAt: null,
        prefetchedWorkPost: contactTarget,
      });
      setFeedback(
        <>
          Work request sent for &ldquo;{contactTarget.title}&rdquo;. Track it in{' '}
          <Link
            to="/requests?tab=sent"
            className="font-semibold underline underline-offset-2 hover:text-emerald-950"
          >
            My Requests → Sent Requests
          </Link>
          .
        </>
      );
      setContactTarget(null);
      setRequestMessage('');
    } catch (err) {
      setRequestError(formatSupabaseError(err, 'Could not send work request.'));
    } finally {
      setRequestSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            {t('find_work_title')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t('find_work_subtitle')}</p>
        </div>

        <button
          type="button"
          onClick={() => setShowPostModal(true)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
          {t('cta_post_job')}
        </button>
      </div>

      {/* Single Simple Search Bar */}
      <form onSubmit={handleSearchSubmit} className="mt-6">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="fw-search" className="sr-only">
              Search work
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="fw-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by work title, description, or location..."
              className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            {searchQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              className="h-11 rounded-lg bg-[#1D4ED8] px-6 text-sm font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap"
            >
              Search
            </button>
          </div>
        </div>
      </form>

      {feedback && (
        <div className="mt-5">
          <SuccessBanner message={feedback} />
        </div>
      )}

      {error && (
        <div className="mt-5">
          <ErrorBanner message={error} onRetry={() => void loadJobs(0, false)} />
        </div>
      )}

      {/* Simple Work Cards */}
      <div className="mt-6">
        {loading ? (
          <LoadingCards />
        ) : jobs.length === 0 ? (
          <EmptyState
            title="No open work found"
            description="No matching work opportunities are available right now."
            actionLabel={searchQuery ? 'Clear Search' : undefined}
            onAction={searchQuery ? handleClearSearch : undefined}
          />
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {jobs.map((job) => (
                <article
                  key={job.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                >
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0F172A]">
                      {job.title}
                    </h2>

                    {job.description && (
                      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600">
                        {job.description}
                      </p>
                    )}

                    <p className="mt-3.5 flex items-center gap-2 text-xs font-medium text-slate-700">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                      <span>{formatWorkLocation(job)}</span>
                    </p>

                    <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
                      <p className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                        <span>
                          <strong className="text-[#0F172A]">Work required:</strong>{' '}
                          {formatReadableDate(job.start_at, 'Flexible')}
                        </span>
                      </p>
                      <p className="pl-5.5 text-slate-500">
                        Posted: {formatReadableDate(job.created_at)}
                      </p>
                      <p className="flex items-center gap-2 pt-1 text-xs text-slate-700">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                        <span>
                          <strong className="text-[#0F172A]">Contact No.:</strong>{' '}
                          {job.contact_phone ? (
                            <a
                              href={toTelHref(job.contact_phone)}
                              className="font-mono font-semibold text-[#1D4ED8] hover:underline"
                            >
                              {job.contact_phone}
                            </a>
                          ) : (
                            'Click Contact below'
                          )}
                        </span>
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleOpenContact(job)}
                    className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white hover:bg-[#1E40AF]"
                  >
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    {t('btn_contact')}
                  </button>
                </article>
              ))}
            </div>

            {hasMore && (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadJobs(page + 1, true)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {loadingMore ? 'Loading...' : t('btn_load_more')}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Contact & Request Dialog */}
      {contactTarget && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 py-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fw-contact-title"
        >
          <div className="my-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 id="fw-contact-title" className="font-display text-lg font-bold text-[#0F172A]">
                  {contactTarget.title}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {formatWorkLocation(contactTarget)} · Work required:{' '}
                  {formatReadableDate(contactTarget.start_at, 'Flexible')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContactTarget(null)}
                aria-label="Close contact dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
                Contact Phone Number
              </p>
              {contactLoading ? (
                <p className="mt-2 text-sm text-slate-600">Loading saved contact number...</p>
              ) : contactError ? (
                <div className="mt-2">
                  <ErrorBanner message={contactError} />
                </div>
              ) : contactDetails?.phone ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-base font-bold text-[#0F172A]">
                    {contactDetails.phone}
                  </span>
                  <a
                    href={toTelHref(contactDetails.phone)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    Call Now
                  </a>
                </div>
              ) : contactRpcUnavailable ? (
                <p className="mt-2 text-sm text-slate-600">
                  Send a work request below to connect. (Direct phone preview will appear after running the setup SQL once.)
                </p>
              ) : (
                <p className="mt-2 text-sm text-slate-600">
                  Phone number is not available in the saved profile.
                </p>
              )}
            </div>

            <form onSubmit={handleSendWorkRequest} className="mt-5 border-t border-slate-100 pt-4 space-y-3">
              <div>
                <label htmlFor="fw-req-msg" className="block text-sm font-semibold text-[#0F172A]">
                  Send Work Request (Optional)
                </label>
                <textarea
                  id="fw-req-msg"
                  rows={2}
                  value={requestMessage}
                  onChange={(e) => setRequestMessage(e.target.value)}
                  placeholder="Write a short message to confirm availability..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              {requestError && <ErrorBanner message={requestError} />}

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setContactTarget(null)}
                  className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={requestSubmitting}
                  className="h-10 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  {requestSubmitting ? 'Sending...' : 'Send Work Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Work Post Modal */}
      {showPostModal && user && (
        <WorkPostFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          onClose={() => setShowPostModal(false)}
          onSaved={(savedJob) => {
            setShowPostModal(false);
            setFeedback(
              <>
                Work post &ldquo;{savedJob.title}&rdquo; is now published in Find Work and added to{' '}
                <Link
                  to="/requests?tab=posts"
                  className="font-semibold underline underline-offset-2 hover:text-emerald-950"
                >
                  My Requests → My Posts
                </Link>
                .
              </>
            );
          }}
        />
      )}
    </div>
  );
}

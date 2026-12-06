import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Calendar, MapPin, Phone, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { ContactDetails, WorkerListing } from '../types/database';
import { searchActiveWorkers } from '../services/workerService';
import { createWorkRequest, getOwnerContactDetails } from '../services/requestService';
import {
  formatReadableDate,
  getTodayDateInputValue,
  toMiddayIsoFromDateInput,
  validateWorkOrAvailabilityDate,
} from '../utils/dates';
import { formatSupabaseError, isSchemaSetupError } from '../lib/errors';
import { isMissingRpcFunctionError } from '../utils/supabaseCompat';
import { WorkerListingFormModal } from '../features/workers/WorkerListingFormModal';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

function formatWorkerLocation(worker: WorkerListing): string {
  const parts = [worker.service_area, worker.service_city]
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

function formatWorkerDescription(worker: WorkerListing): string {
  const desc = worker.description.trim();
  const title = worker.occupation_title.trim();
  if (desc && title && !desc.toLowerCase().includes(title.toLowerCase())) {
    return `${title} — ${desc}`;
  }
  return desc || title;
}

function toTelHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export function FindWorkersPage() {
  const { user, publicProfile } = useAuth();
  const { t } = useLanguage();

  const [searchQuery, setSearchQuery] = useState('');
  const [workers, setWorkers] = useState<WorkerListing[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ReactNode | null>(null);

  const [showListingModal, setShowListingModal] = useState(false);

  // Contact & Work Request Modal
  const todayStr = getTodayDateInputValue();
  const [contactTarget, setContactTarget] = useState<WorkerListing | null>(null);
  const [contactDetails, setContactDetails] = useState<ContactDetails | null>(null);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactRpcUnavailable, setContactRpcUnavailable] = useState(false);
  const [requestDate, setRequestDate] = useState('');
  const [requestMessage, setRequestMessage] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const loadWorkers = useCallback(
    async (targetPage: number, append: boolean, qOverride?: string) => {
      if (!user) return;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await searchActiveWorkers({
          filters: { q: qOverride !== undefined ? qOverride : searchQuery },
          tab: 'all',
          currentUserId: user.id,
          page: targetPage,
          pageSize: 12,
        });

        setWorkers((prev) => (append ? [...prev, ...res.items] : res.items));
        setHasMore(res.hasMore);
        setPage(targetPage);
      } catch (err) {
        setError(formatSupabaseError(err, 'Could not load worker profiles.'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [user, searchQuery]
  );

  useEffect(() => {
    void loadWorkers(0, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadWorkers(0, false, searchQuery);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    void loadWorkers(0, false, '');
  };

  const handleOpenContact = async (worker: WorkerListing) => {
    setContactTarget(worker);
    setContactDetails(
      worker.contact_phone
        ? {
            participant_user_id: worker.user_id,
            display_name: worker.public_profile?.display_name ?? '',
            phone: worker.contact_phone,
            email: '',
          }
        : null
    );
    setContactError(null);
    setContactRpcUnavailable(false);
    setRequestDate('');
    setRequestMessage('');
    setRequestError(null);
    setContactLoading(!worker.contact_phone);
    try {
      const details = await getOwnerContactDetails({ workerListingId: worker.id });
      setContactDetails({
        ...details,
        phone: details.phone || worker.contact_phone || '',
      });
    } catch (err) {
      if (!worker.contact_phone) {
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

    const dateCheck = validateWorkOrAvailabilityDate(requestDate, {
      label: 'Work required date',
      required: false,
      today: todayStr,
    });
    if (!dateCheck.valid) {
      setRequestError(dateCheck.error ?? 'Invalid date selected.');
      return;
    }
    const startIso = requestDate ? toMiddayIsoFromDateInput(requestDate) : null;

    setRequestSubmitting(true);
    try {
      await createWorkRequest({
        workerListingId: contactTarget.id,
        message: requestMessage.trim(),
        requestedStartAt: startIso,
        requestedEndAt: null,
        prefetchedWorkerListing: contactTarget,
      });
      setFeedback(
        <>
          Work request sent to {contactTarget.public_profile?.display_name ?? 'worker'}. Track it in{' '}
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
      setRequestDate('');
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
            {t('find_workers_title')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t('find_workers_subtitle')}</p>
        </div>

        <button
          type="button"
          onClick={() => setShowListingModal(true)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
          {t('cta_create_listing')}
        </button>
      </div>

      {/* Single Simple Search Bar */}
      <form onSubmit={handleSearchSubmit} className="mt-6">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="fwr-search" className="sr-only">
              Search workers
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="fwr-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by worker name, skill, or location..."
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
          <ErrorBanner message={error} onRetry={() => void loadWorkers(0, false)} />
        </div>
      )}

      {/* Simple Worker Cards */}
      <div className="mt-6">
        {loading ? (
          <LoadingCards />
        ) : workers.length === 0 ? (
          <EmptyState
            title="No workers found"
            description="No matching worker profiles are available right now."
            actionLabel={searchQuery ? 'Clear Search' : undefined}
            onAction={searchQuery ? handleClearSearch : undefined}
          />
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {workers.map((worker) => {
                const shortDescription = formatWorkerDescription(worker);
                return (
                  <article
                    key={worker.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                  >
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#0F172A]">
                        {worker.public_profile?.display_name ?? 'Registered Worker'}
                      </h2>

                      {shortDescription && (
                        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600">
                          {shortDescription}
                        </p>
                      )}

                      {worker.experience_years > 0 && (
                        <p className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-700 tabular-nums">
                          <Briefcase className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                          <span>
                            {worker.experience_years}{' '}
                            {worker.experience_years === 1 ? 'year' : 'years'} experience
                          </span>
                        </p>
                      )}

                      <p className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-700">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                        <span>{formatWorkerLocation(worker)}</span>
                      </p>

                      <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
                        <p className="flex items-center gap-2">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                          <span>
                            <strong className="text-[#0F172A]">Available from:</strong>{' '}
                            {formatReadableDate(worker.available_from, 'Flexible')}
                          </span>
                        </p>
                        <p className="pl-5.5 text-slate-500">
                          Posted: {formatReadableDate(worker.created_at)}
                        </p>
                        <p className="flex items-center gap-2 pt-1 text-xs text-slate-700">
                          <Phone className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                          <span>
                            <strong className="text-[#0F172A]">Contact No.:</strong>{' '}
                            {worker.contact_phone ? (
                              <a
                                href={toTelHref(worker.contact_phone)}
                                className="font-mono font-semibold text-[#1D4ED8] hover:underline"
                              >
                                {worker.contact_phone}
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
                      onClick={() => void handleOpenContact(worker)}
                      className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white hover:bg-[#1E40AF]"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      {t('btn_contact')}
                    </button>
                  </article>
                );
              })}
            </div>

            {hasMore && (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadWorkers(page + 1, true)}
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
          aria-labelledby="fwr-contact-title"
        >
          <div className="my-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 id="fwr-contact-title" className="font-display text-lg font-bold text-[#0F172A]">
                  {contactTarget.public_profile?.display_name ?? 'Registered Worker'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {formatWorkerLocation(contactTarget)} · Available from:{' '}
                  {formatReadableDate(contactTarget.available_from, 'Flexible')}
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
                <label htmlFor="fwr-req-date" className="block text-xs font-semibold text-[#0F172A]">
                  Work Required Date (Optional)
                </label>
                <input
                  id="fwr-req-date"
                  type="date"
                  min={todayStr}
                  value={requestDate}
                  onChange={(e) => setRequestDate(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="fwr-req-msg" className="block text-sm font-semibold text-[#0F172A]">
                  Send Work Request
                </label>
                <textarea
                  id="fwr-req-msg"
                  rows={2}
                  required
                  value={requestMessage}
                  onChange={(e) => setRequestMessage(e.target.value)}
                  placeholder="Describe the work and location..."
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

      {/* Create Worker Profile Modal */}
      {showListingModal && user && (
        <WorkerListingFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          onClose={() => setShowListingModal(false)}
          onSaved={(saved) => {
            setShowListingModal(false);
            setFeedback(
              <>
                Worker profile &ldquo;{saved.occupation_title}&rdquo; is now published in Find Workers and added to{' '}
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

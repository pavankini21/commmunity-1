import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Award, MapPin, Plus, Search, User as UserIcon, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  AVAILABILITY_MODES,
  PAYMENT_UNITS,
  TRADE_CATEGORIES,
  type AvailabilityMode,
  type PaymentUnit,
  type WorkerListing,
} from '../types/database';
import { searchActiveWorkers, type WorkerSearchTab } from '../services/workerService';
import { createWorkRequest } from '../services/requestService';
import { getPublicImageUrl } from '../services/storageService';
import { formatPerWorkerRate } from '../utils/payment';
import { validateScheduleWindow } from '../utils/validation';
import { formatSupabaseError } from '../lib/errors';
import { WorkerListingFormModal } from '../features/workers/WorkerListingFormModal';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

export function FindWorkersPage() {
  const { user, publicProfile } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<WorkerSearchTab>('all');
  const [workers, setWorkers] = useState<WorkerListing[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState('');
  const [tradeOption, setTradeOption] = useState('');
  const [customTradeFilter, setCustomTradeFilter] = useState('');
  const tradeCategory = tradeOption === '__custom__' ? customTradeFilter.trim() : tradeOption;
  const [skill, setSkill] = useState('');
  const [city, setCity] = useState('');
  const [minExperience, setMinExperience] = useState('');
  const [maxExpectedAmount, setMaxExpectedAmount] = useState('');
  const [paymentUnit, setPaymentUnit] = useState<PaymentUnit | ''>('');
  const [availabilityMode, setAvailabilityMode] = useState<AvailabilityMode | ''>('');

  // Modals
  const [hireTarget, setHireTarget] = useState<WorkerListing | null>(null);
  const [hireMessage, setHireMessage] = useState('');
  const [hireStartLocal, setHireStartLocal] = useState('');
  const [hireEndLocal, setHireEndLocal] = useState('');
  const [hireSubmitting, setHireSubmitting] = useState(false);
  const [hireError, setHireError] = useState<string | null>(null);
  const [showListingModal, setShowListingModal] = useState(false);

  const loadWorkers = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!user) return;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await searchActiveWorkers({
          filters: {
            q,
            tradeCategory,
            skill,
            city,
            minExperience: minExperience ? Number(minExperience) : undefined,
            maxExpectedAmount: maxExpectedAmount ? Number(maxExpectedAmount) : undefined,
            paymentUnit,
            availabilityMode,
          },
          tab,
          currentUserId: user.id,
          preferredCity: publicProfile?.city,
          page: targetPage,
          pageSize: 12,
        });

        setWorkers((prev) => (append ? [...prev, ...res.items] : res.items));
        setHasMore(res.hasMore);
        setPage(targetPage);
      } catch (err) {
        setError(formatSupabaseError(err, 'Could not fetch worker listings.'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      user,
      q,
      tradeCategory,
      skill,
      city,
      minExperience,
      maxExpectedAmount,
      paymentUnit,
      availabilityMode,
      tab,
      publicProfile?.city,
    ]
  );

  useEffect(() => {
    void loadWorkers(0, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, tab]);

  const handleFilterSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadWorkers(0, false);
  };

  const handleClearFilters = () => {
    setQ('');
    setTradeOption('');
    setCustomTradeFilter('');
    setSkill('');
    setCity('');
    setMinExperience('');
    setMaxExpectedAmount('');
    setPaymentUnit('');
    setAvailabilityMode('');
    if (!user) return;
    void searchActiveWorkers({
      filters: {},
      tab,
      currentUserId: user.id,
      preferredCity: publicProfile?.city,
      page: 0,
      pageSize: 12,
    })
      .then((res) => {
        setWorkers(res.items);
        setHasMore(res.hasMore);
        setPage(0);
        setError(null);
      })
      .catch((err) => setError(formatSupabaseError(err)));
  };

  const handleHireSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!hireTarget || hireSubmitting) return;
    setHireError(null);

    const startIso = hireStartLocal ? new Date(hireStartLocal).toISOString() : null;
    const endIso = hireEndLocal ? new Date(hireEndLocal).toISOString() : null;
    const scheduleCheck = validateScheduleWindow(startIso, endIso);
    if (!scheduleCheck.valid) {
      setHireError(scheduleCheck.error ?? 'Invalid schedule window.');
      return;
    }

    setHireSubmitting(true);
    try {
      await createWorkRequest({
        workerListingId: hireTarget.id,
        message: hireMessage,
        requestedStartAt: startIso,
        requestedEndAt: endIso,
      });
      setFeedback(
        `Hiring request sent to ${hireTarget.public_profile?.display_name ?? 'worker'} for ${hireTarget.trade_category}.`
      );
      setHireTarget(null);
      setHireMessage('');
      setHireStartLocal('');
      setHireEndLocal('');
    } catch (err) {
      setHireError(formatSupabaseError(err, 'Could not send hiring request.'));
    } finally {
      setHireSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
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

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div role="tablist" aria-label="Worker listing view" className="inline-flex rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'top'}
            onClick={() => setTab('top')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'top'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_top_workers')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'related'}
            onClick={() => setTab('related')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'related'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_related_workers')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            onClick={() => setTab('all')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'all'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_all_workers')}
          </button>
        </div>

        <p className="text-xs text-slate-600">
          Private contact numbers remain hidden until a worker accepts your request.
        </p>
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleFilterSubmit}
        className="mt-5 rounded-xl border border-slate-200 bg-white p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="fwr-search" className="sr-only">
              Search workers
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="fwr-search"
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title, trade, or bio..."
                className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fwr-trade" className="sr-only">
              Trade category
            </label>
            <select
              id="fwr-trade"
              value={tradeOption}
              onChange={(e) => setTradeOption(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">{t('filter_trade_all')}</option>
              {TRADE_CATEGORIES.map((trade) => (
                <option key={trade} value={trade}>
                  {trade}
                </option>
              ))}
              <option value="__custom__">{t('filter_trade_custom')}</option>
            </select>
            {tradeOption === '__custom__' && (
              <input
                id="fwr-custom-trade"
                type="text"
                value={customTradeFilter}
                onChange={(e) => setCustomTradeFilter(e.target.value)}
                placeholder="Type of work needed..."
                aria-label="Custom work type filter"
                className="mt-2 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            )}
          </div>

          <div>
            <label htmlFor="fwr-city" className="sr-only">
              City or area
            </label>
            <input
              id="fwr-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={t('filter_city_placeholder')}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fwr-skill" className="sr-only">
              Skill keyword
            </label>
            <input
              id="fwr-skill"
              type="text"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              placeholder={t('filter_skill_placeholder')}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fwr-exp" className="sr-only">
              Minimum experience years
            </label>
            <input
              id="fwr-exp"
              type="number"
              min={0}
              value={minExperience}
              onChange={(e) => setMinExperience(e.target.value)}
              placeholder="Min experience (years)"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fwr-max-pay" className="sr-only">
              Max rate in INR
            </label>
            <input
              id="fwr-max-pay"
              type="number"
              min={1}
              value={maxExpectedAmount}
              onChange={(e) => setMaxExpectedAmount(e.target.value)}
              placeholder="Max rate per worker (₹)"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fwr-unit" className="sr-only">
              Payment unit
            </label>
            <select
              id="fwr-unit"
              value={paymentUnit}
              onChange={(e) => setPaymentUnit(e.target.value as PaymentUnit | '')}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">{t('filter_payment_all')}</option>
              {PAYMENT_UNITS.map((unit) => (
                <option key={unit.value} value={unit.value}>
                  {unit.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="fwr-avail" className="sr-only">
              Availability mode
            </label>
            <select
              id="fwr-avail"
              value={availabilityMode}
              onChange={(e) => setAvailabilityMode(e.target.value as AvailabilityMode | '')}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">All Availability</option>
              {AVAILABILITY_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={handleClearFilters}
            className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {t('filter_clear')}
          </button>
          <button
            type="submit"
            className="h-9 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
          >
            Search Workers
          </button>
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

      {/* Results */}
      <div className="mt-6">
        {loading ? (
          <LoadingCards />
        ) : workers.length === 0 ? (
          <EmptyState
            title={t('empty_workers_title')}
            description={t('empty_workers_desc')}
            actionLabel={tab !== 'all' ? 'Show All Workers' : t('filter_clear')}
            onAction={() => {
              if (tab !== 'all') {
                setTab('all');
              } else {
                handleClearFilters();
              }
            }}
          />
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {workers.map((worker) => {
                const photoUrl = getPublicImageUrl(
                  worker.cover_image_path ?? worker.public_profile?.avatar_path
                );
                const availLabel =
                  AVAILABILITY_MODES.find((a) => a.value === worker.availability_mode)?.label ??
                  worker.availability_mode;

                return (
                  <article
                    key={worker.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                  >
                    <div>
                      <div className="flex items-start gap-3.5">
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                          {photoUrl ? (
                            <img
                              src={photoUrl}
                              alt={`${worker.public_profile?.display_name ?? 'Worker'} — ${worker.trade_category}`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-400">
                              <UserIcon className="h-6 w-6" aria-hidden="true" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-slate-500">
                            <span className="font-semibold text-[#1D4ED8]">
                              {worker.trade_category}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{worker.experience_years} yrs exp</span>
                          </div>
                          <h2 className="mt-0.5 truncate font-display text-base font-bold text-[#0F172A]">
                            {worker.occupation_title}
                          </h2>
                          <p className="text-xs font-medium text-slate-700">
                            {worker.public_profile?.display_name ?? 'Registered Worker'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {[worker.service_area, worker.service_city].filter(Boolean).join(', ')} (
                          {worker.service_radius_km} km)
                        </span>
                        {(worker.public_profile?.verified_completed_count ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 tabular-nums">
                            <Award className="h-3.5 w-3.5" aria-hidden="true" />
                            {worker.public_profile?.verified_completed_count} verified jobs
                          </span>
                        )}
                      </div>

                      {worker.description && (
                        <p className="mt-3 line-clamp-2 text-sm text-slate-600">
                          {worker.description}
                        </p>
                      )}

                      {worker.skills.length > 0 && (
                        <p className="mt-2.5 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">Skills:</span>{' '}
                          {worker.skills.join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <div className="rounded-lg bg-blue-50/70 p-3 tabular-nums">
                        <p className="text-sm font-bold text-[#0F172A]">
                          {formatPerWorkerRate(
                            worker.expected_amount_per_worker,
                            worker.payment_unit
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">{availLabel}</p>
                      </div>

                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setHireTarget(worker);
                            setHireMessage('');
                            setHireStartLocal('');
                            setHireEndLocal('');
                            setHireError(null);
                          }}
                          className="h-9 w-full rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                        >
                          {t('btn_request_worker')}
                        </button>
                      </div>
                    </div>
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

      {/* Hire Request Modal */}
      {hireTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hire-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="hire-modal-title" className="font-display text-lg font-bold text-[#0F172A]">
                Request {hireTarget.public_profile?.display_name ?? 'Worker'} (
                {hireTarget.trade_category})
              </h2>
              <button
                type="button"
                onClick={() => setHireTarget(null)}
                aria-label="Close hiring request dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-xs text-slate-700 tabular-nums">
              <p className="font-semibold text-[#0F172A]">{hireTarget.occupation_title}</p>
              <p className="mt-0.5 font-semibold text-[#1D4ED8]">
                Expected rate:{' '}
                {formatPerWorkerRate(
                  hireTarget.expected_amount_per_worker,
                  hireTarget.payment_unit
                )}
              </p>
            </div>

            {hireError && (
              <div className="mt-4">
                <ErrorBanner message={hireError} />
              </div>
            )}

            <form onSubmit={handleHireSubmit} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="hr-start" className="block text-xs font-semibold text-[#0F172A]">
                    Requested Start (Optional)
                  </label>
                  <input
                    id="hr-start"
                    type="datetime-local"
                    value={hireStartLocal}
                    onChange={(e) => setHireStartLocal(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="hr-end" className="block text-xs font-semibold text-[#0F172A]">
                    Requested End (Optional)
                  </label>
                  <input
                    id="hr-end"
                    type="datetime-local"
                    value={hireEndLocal}
                    onChange={(e) => setHireEndLocal(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500">
                When a start and end time are provided, the database automatically checks for booking conflicts across all trades owned by this worker.
              </p>

              <div>
                <label htmlFor="hr-msg" className="block text-sm font-semibold text-[#0F172A]">
                  Work Details &amp; Location Message
                </label>
                <textarea
                  id="hr-msg"
                  rows={3}
                  required
                  value={hireMessage}
                  onChange={(e) => setHireMessage(e.target.value)}
                  placeholder="Describe the task, locality, and any materials or tools needed."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setHireTarget(null)}
                  className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={hireSubmitting}
                  className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  {hireSubmitting ? 'Sending...' : 'Send Hiring Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Trade Listing Modal */}
      {showListingModal && user && (
        <WorkerListingFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          onClose={() => setShowListingModal(false)}
          onSaved={(saved) => {
            setShowListingModal(false);
            setFeedback(`Worker listing "${saved.occupation_title}" published.`);
          }}
        />
      )}
    </div>
  );
}

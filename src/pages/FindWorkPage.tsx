import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Calendar, MapPin, Plus, Search, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  PAYMENT_UNITS,
  SCHEDULE_TYPES,
  TRADE_CATEGORIES,
  type PaymentUnit,
  type ScheduleType,
  type WorkPost,
  type WorkerListing,
} from '../types/database';
import { searchOpenJobs, type JobSearchTab } from '../services/jobService';
import { getMyWorkerListings } from '../services/workerService';
import { createWorkRequest } from '../services/requestService';
import { getPublicImageUrl } from '../services/storageService';
import {
  formatEstimatedTotal,
  formatPerWorkerRate,
} from '../utils/payment';
import { getRemainingVacancies } from '../utils/booking';
import { formatSupabaseError } from '../lib/errors';
import { WorkPostFormModal } from '../features/jobs/WorkPostFormModal';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

export function FindWorkPage() {
  const { user, publicProfile } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<JobSearchTab>('related');
  const [myListings, setMyListings] = useState<WorkerListing[]>([]);
  const [jobs, setJobs] = useState<WorkPost[]>([]);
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
  const [city, setCity] = useState('');
  const [skill, setSkill] = useState('');
  const [paymentUnit, setPaymentUnit] = useState<PaymentUnit | ''>('');
  const [duration, setDuration] = useState('');
  const [scheduleType, setScheduleType] = useState<ScheduleType | ''>('');
  const [startDate, setStartDate] = useState('');

  // Modals
  const [applyTarget, setApplyTarget] = useState<WorkPost | null>(null);
  const [applyMessage, setApplyMessage] = useState('');
  const [applySubmitting, setApplySubmitting] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [showPostModal, setShowPostModal] = useState(false);

  const loadJobs = useCallback(
    async (targetPage: number, append: boolean, listingsOverride?: WorkerListing[]) => {
      if (!user) return;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const activeUserListings = listingsOverride ?? myListings;
        const result = await searchOpenJobs({
          filters: {
            q,
            tradeCategory,
            city,
            skill,
            paymentUnit,
            duration,
            scheduleType,
            startDate,
          },
          tab,
          currentUserId: user.id,
          myListings: activeUserListings,
          profileCity: publicProfile?.city,
          page: targetPage,
          pageSize: 12,
        });

        setJobs((prev) => (append ? [...prev, ...result.items] : result.items));
        setHasMore(result.hasMore);
        setPage(targetPage);
      } catch (err) {
        setError(formatSupabaseError(err, 'Could not fetch open jobs.'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      user,
      myListings,
      q,
      tradeCategory,
      city,
      skill,
      paymentUnit,
      duration,
      scheduleType,
      startDate,
      tab,
      publicProfile?.city,
    ]
  );

  useEffect(() => {
    if (!user) return;
    let active = true;
    getMyWorkerListings(user.id)
      .then((list) => {
        if (!active) return;
        setMyListings(list);
        void loadJobs(0, false, list);
      })
      .catch(() => {
        if (!active) return;
        void loadJobs(0, false, []);
      });
    return () => {
      active = false;
    };
    // Initial load when user or tab changes; filter submission triggers loadJobs explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, tab]);

  const handleFilterSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadJobs(0, false);
  };

  const handleClearFilters = () => {
    setQ('');
    setTradeOption('');
    setCustomTradeFilter('');
    setCity('');
    setSkill('');
    setPaymentUnit('');
    setDuration('');
    setScheduleType('');
    setStartDate('');
    setTimeout(() => {
      if (!user) return;
      void searchOpenJobs({
        filters: {},
        tab,
        currentUserId: user.id,
        myListings,
        profileCity: publicProfile?.city,
        page: 0,
        pageSize: 12,
      })
        .then((res) => {
          setJobs(res.items);
          setHasMore(res.hasMore);
          setPage(0);
          setError(null);
        })
        .catch((err) => setError(formatSupabaseError(err)));
    }, 0);
  };

  const handleApplySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!applyTarget || applySubmitting) return;
    setApplyError(null);
    setApplySubmitting(true);
    try {
      await createWorkRequest({
        workPostId: applyTarget.id,
        message: applyMessage,
        requestedStartAt: applyTarget.start_at,
        requestedEndAt: applyTarget.end_at,
      });
      setFeedback(`Application sent for "${applyTarget.title}".`);
      setApplyTarget(null);
      setApplyMessage('');
    } catch (err) {
      setApplyError(formatSupabaseError(err, 'Could not submit application.'));
    } finally {
      setApplySubmitting(false);
    }
  };

  const activeTradeSummary = Array.from(
    new Set(myListings.filter((l) => l.status === 'Active').map((l) => l.trade_category))
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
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

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div role="tablist" aria-label="Job feed view" className="inline-flex rounded-lg bg-slate-100 p-1">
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
            {t('tab_related_work')}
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
            {t('tab_all_open_work')}
          </button>
        </div>

        {tab === 'related' && (
          <p className="text-xs text-slate-600">
            {activeTradeSummary.length > 0
              ? `Filtered by your active trades: ${activeTradeSummary.join(', ')}`
              : publicProfile?.city
                ? `Showing open jobs in ${publicProfile.city}`
                : 'Showing open jobs (add a worker trade listing to narrow Related Work)'}
          </p>
        )}
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleFilterSubmit}
        className="mt-5 rounded-xl border border-slate-200 bg-white p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="fw-search" className="sr-only">
              Search jobs
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="fw-search"
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('filter_search_placeholder')}
                className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fw-trade" className="sr-only">
              Trade category
            </label>
            <select
              id="fw-trade"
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
                id="fw-custom-trade"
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
            <label htmlFor="fw-city" className="sr-only">
              City or area
            </label>
            <input
              id="fw-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={t('filter_city_placeholder')}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fw-skill" className="sr-only">
              Skill keyword
            </label>
            <input
              id="fw-skill"
              type="text"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              placeholder={t('filter_skill_placeholder')}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fw-payment" className="sr-only">
              Payment unit
            </label>
            <select
              id="fw-payment"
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
            <label htmlFor="fw-duration" className="sr-only">
              Duration
            </label>
            <input
              id="fw-duration"
              type="text"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              placeholder="Duration (e.g. 2 days)"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fw-sched" className="sr-only">
              Schedule type
            </label>
            <select
              id="fw-sched"
              value={scheduleType}
              onChange={(e) => setScheduleType(e.target.value as ScheduleType | '')}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">All Schedules</option>
              {SCHEDULE_TYPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="fw-date" className="sr-only">
              Start date from
            </label>
            <input
              id="fw-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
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
            Search Open Jobs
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
          <ErrorBanner message={error} onRetry={() => void loadJobs(0, false)} />
        </div>
      )}

      {/* Results */}
      <div className="mt-6">
        {loading ? (
          <LoadingCards />
        ) : jobs.length === 0 ? (
          <EmptyState
            title={t('empty_jobs_title')}
            description={t('empty_jobs_desc')}
            actionLabel={tab === 'related' ? 'View All Open Work' : t('filter_clear')}
            onAction={() => {
              if (tab === 'related') {
                setTab('all');
              } else {
                handleClearFilters();
              }
            }}
          />
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {jobs.map((job) => {
                const remaining = getRemainingVacancies(job.workers_required, job.filled_count);
                const jobPhotoUrl = getPublicImageUrl(job.cover_image_path);
                return (
                  <article
                    key={job.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                  >
                    <div>
                      {/* Clean unboxed metadata row */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                        <span className="font-semibold text-[#1D4ED8]">{job.trade_category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.schedule_type}</span>
                        <span aria-hidden="true">·</span>
                        <span>Duration: {job.duration || 'Flexible'}</span>
                      </div>

                      <h2 className="mt-2 font-display text-lg font-bold text-[#0F172A]">
                        {job.title}
                      </h2>

                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span>
                          {[job.area, job.city].filter(Boolean).join(', ')}
                          {job.hirer_profile?.display_name
                            ? ` · Posted by ${job.hirer_profile.display_name}`
                            : ''}
                        </span>
                      </p>

                      {jobPhotoUrl && (
                        <div className="mt-3 h-36 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
                          <img
                            src={jobPhotoUrl}
                            alt={job.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}

                      {job.description && (
                        <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-slate-600">
                          {job.description}
                        </p>
                      )}

                      {job.required_skills.length > 0 && (
                        <p className="mt-3 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">Skills:</span>{' '}
                          {job.required_skills.join(', ')}
                        </p>
                      )}

                      {job.start_at && (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                          <span>
                            {new Date(job.start_at).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="mt-5 border-t border-slate-100 pt-4">
                      {/* Per-worker rate & combined total */}
                      <div className="rounded-lg bg-blue-50/70 p-3 tabular-nums">
                        <p className="text-sm font-bold text-[#0F172A]">
                          {formatPerWorkerRate(job.payment_amount_per_worker, job.payment_unit)}
                        </p>
                        <p className="mt-0.5 text-xs font-medium text-[#1D4ED8]">
                          {formatEstimatedTotal(
                            job.payment_amount_per_worker,
                            job.workers_required,
                            job.payment_unit
                          )}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 tabular-nums">
                          <Users className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          {remaining} of {job.workers_required} open
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            setApplyTarget(job);
                            setApplyMessage('');
                            setApplyError(null);
                          }}
                          className="h-9 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap"
                        >
                          {t('btn_apply')}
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

      {/* Apply Modal */}
      {applyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="apply-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="apply-modal-title" className="font-display text-lg font-bold text-[#0F172A]">
                Apply for {applyTarget.title}
              </h2>
              <button
                type="button"
                onClick={() => setApplyTarget(null)}
                aria-label="Close application dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-xs text-slate-700 tabular-nums">
              <p className="font-semibold text-[#0F172A]">
                {formatPerWorkerRate(
                  applyTarget.payment_amount_per_worker,
                  applyTarget.payment_unit
                )}
              </p>
              <p className="mt-0.5 text-[#1D4ED8]">
                {formatEstimatedTotal(
                  applyTarget.payment_amount_per_worker,
                  applyTarget.workers_required,
                  applyTarget.payment_unit
                )}{' '}
                ({applyTarget.workers_required} workers required)
              </p>
            </div>

            {applyError && (
              <div className="mt-4">
                <ErrorBanner message={applyError} />
              </div>
            )}

            <form onSubmit={handleApplySubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="apply-msg" className="block text-sm font-semibold text-[#0F172A]">
                  Message to Hirer (Optional)
                </label>
                <textarea
                  id="apply-msg"
                  rows={3}
                  value={applyMessage}
                  onChange={(e) => setApplyMessage(e.target.value)}
                  placeholder="Mention your relevant experience, tools, and availability."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <p className="text-xs text-slate-500">
                Your phone number stays private until the hirer accepts your application.
              </p>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setApplyTarget(null)}
                  className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applySubmitting}
                  className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  {applySubmitting ? 'Submitting...' : 'Confirm Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Post a Job Modal */}
      {showPostModal && user && (
        <WorkPostFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          onClose={() => setShowPostModal(false)}
          onSaved={(savedJob) => {
            setShowPostModal(false);
            setFeedback(`Job "${savedJob.title}" posted successfully.`);
          }}
        />
      )}
    </div>
  );
}

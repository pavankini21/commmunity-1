import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowRight,
  Briefcase,
  IndianRupee,
  MapPin,
  Plus,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getRecentOpenJobs } from '../services/jobService';
import { getRecentActiveWorkers } from '../services/workerService';
import { getPublicImageUrl } from '../services/storageService';
import { formatEstimatedTotal, formatPerWorkerRate } from '../utils/payment';
import { getRemainingVacancies } from '../utils/booking';
import type { WorkPost, WorkerListing } from '../types/database';
import { LoadingCards } from '../components/StateFeedback';

export function LandingPage() {
  const { user, isConfigured } = useAuth();
  const { t } = useLanguage();

  const [liveJobs, setLiveJobs] = useState<WorkPost[]>([]);
  const [liveWorkers, setLiveWorkers] = useState<WorkerListing[]>([]);
  const [loadingListings, setLoadingListings] = useState(false);

  useEffect(() => {
    if (!isConfigured || !user) {
      setLiveJobs([]);
      setLiveWorkers([]);
      setLoadingListings(false);
      return;
    }

    let active = true;
    setLoadingListings(true);

    Promise.allSettled([getRecentOpenJobs(3), getRecentActiveWorkers(3)])
      .then(([jobsRes, workersRes]) => {
        if (!active) return;
        setLiveJobs(jobsRes.status === 'fulfilled' ? jobsRes.value : []);
        setLiveWorkers(workersRes.status === 'fulfilled' ? workersRes.value : []);
      })
      .finally(() => {
        if (active) setLoadingListings(false);
      });

    return () => {
      active = false;
    };
  }, [isConfigured, user]);

  const hasLiveListings = liveJobs.length > 0 || liveWorkers.length > 0;

  const platformHighlights = [
    {
      icon: Briefcase,
      title: t('home_card_jobs_title'),
      desc: t('home_card_jobs_desc'),
    },
    {
      icon: Users,
      title: t('home_card_workers_title'),
      desc: t('home_card_workers_desc'),
    },
    {
      icon: IndianRupee,
      title: t('home_card_inr_title'),
      desc: t('home_card_inr_desc'),
    },
    {
      icon: ShieldCheck,
      title: t('home_card_privacy_title'),
      desc: t('home_card_privacy_desc'),
    },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div>
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200 bg-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-50/80 to-transparent"
          />

          <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-16">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="lg:col-span-7"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-[#1D4ED8]">
                {t('hero_kicker')}
              </p>
              <h1 className="mt-3 font-display text-[clamp(2.15rem,4.1vw,3.4rem)] font-extrabold leading-[1.08] tracking-tight text-[#0F172A] [text-wrap:balance]">
                {t('hero_title')}
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
                {t('hero_subtitle')}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to={user ? '/find-work' : '/auth'}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-6 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#1E40AF] whitespace-nowrap"
                >
                  <Briefcase className="h-4 w-4" aria-hidden="true" />
                  {t('cta_find_work')}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  to={user ? '/find-workers' : '/auth'}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-6 text-sm font-semibold text-[#1D4ED8] transition-colors hover:border-blue-300 hover:bg-blue-50 whitespace-nowrap"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  {t('cta_find_workers')}
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-5 text-xs font-medium text-slate-600">
                <span>{t('hero_badge_zero_fees')}</span>
                <span aria-hidden="true">·</span>
                <span>{t('hero_badge_inr')}</span>
                <span aria-hidden="true">·</span>
                <span>{t('hero_badge_langs')}</span>
              </div>
            </motion.div>

            {/* Icon-led Blue & White Platform Structure Grid */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.06, ease: 'easeOut' }}
              className="grid gap-4 sm:grid-cols-2 lg:col-span-5"
            >
              {platformHighlights.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition-colors hover:border-blue-300"
                  >
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-[#1D4ED8]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h2 className="mt-3.5 font-display text-sm font-bold text-[#0F172A]">
                      {item.title}
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </motion.div>
          </div>
        </section>

        {/* Live Listings Section (Real Supabase Records Only, Clean Empty State Otherwise) */}
        <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
                {t('home_live_heading')}
              </h2>
              <p className="mt-1 text-sm text-slate-600">{t('home_live_subtitle')}</p>
            </div>

            {user && (
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  to="/my-listings"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                  {t('cta_post_job')}
                </Link>
              </div>
            )}
          </div>

          <div className="mt-6">
            {loadingListings ? (
              <LoadingCards count={3} />
            ) : hasLiveListings ? (
              <div className="space-y-10">
                {/* Genuine Open Jobs */}
                {liveJobs.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-lg font-bold text-[#0F172A]">
                        {t('home_open_jobs_heading')}
                      </h3>
                      <Link
                        to="/find-work"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                      >
                        {t('home_view_all_jobs')}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>

                    <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                      {liveJobs.map((job) => {
                        const jobPhotoUrl = getPublicImageUrl(job.cover_image_path);
                        const remaining = getRemainingVacancies(
                          job.workers_required,
                          job.filled_count
                        );
                        return (
                          <article
                            key={job.id}
                            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-slate-500">
                                <span className="font-semibold text-[#1D4ED8]">
                                  {job.trade_category}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{job.schedule_type}</span>
                              </div>
                              <h4 className="mt-1.5 font-display text-base font-bold text-[#0F172A]">
                                {job.title}
                              </h4>
                              <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                <span>{[job.area, job.city].filter(Boolean).join(', ')}</span>
                              </p>

                              {jobPhotoUrl && (
                                <div className="mt-3 h-32 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
                                  <img
                                    src={jobPhotoUrl}
                                    alt={job.title}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                </div>
                              )}
                            </div>

                            <div className="mt-4 border-t border-slate-100 pt-3">
                              <div className="rounded-lg bg-blue-50/70 p-3 tabular-nums">
                                <p className="text-sm font-bold text-[#0F172A]">
                                  {formatPerWorkerRate(
                                    job.payment_amount_per_worker,
                                    job.payment_unit
                                  )}
                                </p>
                                <p className="mt-0.5 text-xs font-medium text-[#1D4ED8]">
                                  {formatEstimatedTotal(
                                    job.payment_amount_per_worker,
                                    job.workers_required,
                                    job.payment_unit
                                  )}
                                </p>
                              </div>
                              <div className="mt-3 flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-600 tabular-nums">
                                  {remaining} of {job.workers_required} open
                                </span>
                                <Link
                                  to="/find-work"
                                  className="font-semibold text-[#1D4ED8] hover:underline"
                                >
                                  {t('cta_find_work')} →
                                </Link>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Genuine Active Worker Listings */}
                {liveWorkers.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-lg font-bold text-[#0F172A]">
                        {t('home_active_workers_heading')}
                      </h3>
                      <Link
                        to="/find-workers"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                      >
                        {t('home_view_all_workers')}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>

                    <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                      {liveWorkers.map((worker) => {
                        const photoUrl = getPublicImageUrl(
                          worker.cover_image_path ?? worker.public_profile?.avatar_path
                        );
                        return (
                          <article
                            key={worker.id}
                            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                          >
                            <div>
                              <div className="flex items-start gap-3">
                                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                                  {photoUrl ? (
                                    <img
                                      src={photoUrl}
                                      alt={`${worker.public_profile?.display_name ?? 'Worker'} — ${worker.trade_category}`}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-slate-400">
                                      <UserIcon className="h-5 w-5" aria-hidden="true" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-[#1D4ED8]">
                                    {worker.trade_category}
                                  </p>
                                  <h4 className="truncate font-display text-base font-bold text-[#0F172A]">
                                    {worker.occupation_title}
                                  </h4>
                                  <p className="text-xs text-slate-600">
                                    {worker.public_profile?.display_name ?? 'Registered Worker'}
                                  </p>
                                </div>
                              </div>

                              <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-600">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                <span>
                                  {[worker.service_area, worker.service_city]
                                    .filter(Boolean)
                                    .join(', ')}
                                </span>
                              </p>
                            </div>

                            <div className="mt-4 border-t border-slate-100 pt-3">
                              <div className="rounded-lg bg-blue-50/70 p-3 tabular-nums">
                                <p className="text-sm font-bold text-[#0F172A]">
                                  {formatPerWorkerRate(
                                    worker.expected_amount_per_worker,
                                    worker.payment_unit
                                  )}
                                </p>
                              </div>
                              <div className="mt-3 flex justify-end">
                                <Link
                                  to="/find-workers"
                                  className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                                >
                                  {t('cta_find_workers')} →
                                </Link>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-[#1D4ED8]">
                  <Briefcase className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold text-[#0F172A]">
                  {t('home_empty_title')}
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
                  {user ? t('home_empty_desc_signed_in') : t('home_empty_desc_signed_out')}
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  {user ? (
                    <>
                      <Link
                        to="/my-listings"
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF]"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {t('cta_post_job')}
                      </Link>
                      <Link
                        to="/find-work"
                        className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-[#0F172A] hover:bg-slate-50"
                      >
                        {t('cta_find_work')}
                      </Link>
                    </>
                  ) : (
                    <Link
                      to="/auth"
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF]"
                    >
                      {t('home_cta_sign_in')}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </MotionConfig>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Inbox,
  Phone,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getMyRequests } from '../services/requestService';
import { getRecentRequestsSummary } from '../utils/booking';
import type { WorkRequest } from '../types/database';
import { StatusTag } from '../components/StatusTag';
import { LoadingCards } from '../components/StateFeedback';

export function LandingPage() {
  const { user, isConfigured } = useAuth();
  const { t } = useLanguage();

  const [recentRequests, setRecentRequests] = useState<WorkRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  useEffect(() => {
    if (!isConfigured || !user) {
      setRecentRequests([]);
      setLoadingRequests(false);
      return;
    }

    let active = true;
    setLoadingRequests(true);

    getMyRequests(user.id)
      .then((list) => {
        if (!active) return;
        setRecentRequests(getRecentRequestsSummary(list, 3));
      })
      .catch(() => {
        if (!active) return;
        setRecentRequests([]);
      })
      .finally(() => {
        if (active) setLoadingRequests(false);
      });

    return () => {
      active = false;
    };
  }, [isConfigured, user]);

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
      icon: CheckCircle2,
      title: t('home_card_lifecycle_title'),
      desc: t('home_card_lifecycle_desc'),
    },
    {
      icon: Phone,
      title: t('home_card_contact_title'),
      desc: t('home_card_contact_desc'),
    },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div>
        {/* Concise Hero Overview */}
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
              <h1 className="mt-3 font-display text-[clamp(2.15rem,4.1vw,3.35rem)] font-extrabold leading-[1.08] tracking-tight text-[#0F172A] [text-wrap:balance]">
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
                <span>{t('hero_badge_single_account')}</span>
                <span aria-hidden="true">·</span>
                <span>{t('hero_badge_langs')}</span>
              </div>
            </motion.div>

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
                    className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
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

        {/* Recent Requests Section (Only for signed-in users, max 3 real rows) */}
        {user && (
          <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between gap-4 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
                  {t('recent_requests_heading')}
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  {t('recent_requests_subtitle')}
                </p>
              </div>

              <Link
                to="/requests?tab=received"
                className="inline-flex items-center gap-1 text-sm font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap"
              >
                {t('view_all')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-5">
              {loadingRequests ? (
                <LoadingCards count={3} />
              ) : recentRequests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
                  <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-[#1D4ED8]">
                    <Inbox className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 font-display text-base font-bold text-[#0F172A]">
                    {t('recent_requests_empty')}
                  </h3>
                  <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">
                    {t('recent_requests_empty_desc')}
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-3">
                  {recentRequests.map((req) => {
                    const isReceiver = req.receiver_id === user.id;
                    const counterparty = isReceiver ? req.sender_profile : req.receiver_profile;
                    const requestType = req.work_post
                      ? isReceiver
                        ? 'Work Application (Received)'
                        : 'Work Application (Sent)'
                      : isReceiver
                        ? 'Hiring Request (Received)'
                        : 'Hiring Request (Sent)';
                    const targetLabel = req.work_post
                      ? req.work_post.title
                      : req.worker_listing
                        ? `${req.worker_listing.trade_category} — ${req.worker_listing.occupation_title}`
                        : 'Work Request';

                    return (
                      <Link
                        key={req.id}
                        to={`/requests?requestId=${encodeURIComponent(req.id)}`}
                        className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-[#1D4ED8]">
                              {requestType}
                            </span>
                            <StatusTag status={req.status} />
                          </div>
                          <h3 className="mt-2 font-display text-base font-bold text-[#0F172A] line-clamp-1">
                            {targetLabel}
                          </h3>
                          <p className="mt-1 text-xs text-slate-600">
                            {isReceiver ? 'From' : 'To'}:{' '}
                            <span className="font-semibold text-[#0F172A]">
                              {counterparty?.display_name ?? 'LOCAL JOB User'}
                            </span>
                          </p>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500 tabular-nums">
                          <span>
                            {new Date(req.created_at).toLocaleDateString('en-IN', {
                              dateStyle: 'medium',
                            })}
                          </span>
                          <span className="font-semibold text-[#1D4ED8]">Open →</span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </MotionConfig>
  );
}

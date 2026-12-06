import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Briefcase,
  Calendar,
  Check,
  Edit3,
  Eye,
  Mail,
  MapPin,
  Phone,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  acceptWorkRequest,
  getMyRequests,
  getRequestContactDetails,
  transitionRequestStatus,
} from '../services/requestService';
import { deleteWorkPost, getMyWorkPosts } from '../services/jobService';
import { deleteWorkerListing, getMyWorkerListings } from '../services/workerService';
import { deleteUserImage, getPublicImageUrl } from '../services/storageService';
import type {
  ContactDetails,
  WorkPost,
  WorkRequest,
  WorkerListing,
} from '../types/database';
import {
  getAllowedRequestActions,
  isActiveWorkStatus,
  isWorkHistoryStatus,
} from '../utils/booking';
import { formatReadableDate } from '../utils/dates';
import { formatSupabaseError } from '../lib/errors';
import { WorkPostFormModal } from '../features/jobs/WorkPostFormModal';
import { WorkerListingFormModal } from '../features/workers/WorkerListingFormModal';
import { StatusTag } from '../components/StatusTag';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

type RequestsTab = 'posts' | 'sent' | 'received';

function parseTabParam(raw: string | null): RequestsTab {
  if (raw === 'sent' || raw === 'received' || raw === 'posts') {
    return raw;
  }
  return 'posts';
}

function joinUniqueParts(parts: Array<string | null | undefined>, fallback: string): string {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const trimmed = part?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(trimmed);
    }
  }
  return unique.join(', ') || fallback;
}

function toTelHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export function RequestsPage() {
  const { user, publicProfile, privateProfile, refreshNotificationsCount } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightedId = searchParams.get('requestId');
  const requestedTab = searchParams.get('tab');

  const [tab, setTab] = useState<RequestsTab>(() => parseTabParam(requestedTab));
  const [requests, setRequests] = useState<WorkRequest[]>([]);
  const [workPosts, setWorkPosts] = useState<WorkPost[]>([]);
  const [workerListings, setWorkerListings] = useState<WorkerListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [contactsByReq, setContactsByReq] = useState<Record<string, ContactDetails>>({});
  const [contactLoadingId, setContactLoadingId] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<WorkRequest | null>(null);

  // My Posts modals
  const [viewingJob, setViewingJob] = useState<WorkPost | null>(null);
  const [viewingWorker, setViewingWorker] = useState<WorkerListing | null>(null);
  const [editingJob, setEditingJob] = useState<WorkPost | null>(null);
  const [showJobModal, setShowJobModal] = useState(false);
  const [editingWorker, setEditingWorker] = useState<WorkerListing | null>(null);
  const [showWorkerModal, setShowWorkerModal] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [requestList, myJobs, myWorkers] = await Promise.all([
        getMyRequests(user.id),
        getMyWorkPosts(user.id),
        getMyWorkerListings(user.id),
      ]);
      setRequests(requestList);
      setWorkPosts(myJobs);
      setWorkerListings(myWorkers);

      if (highlightedId) {
        const match = requestList.find((r) => r.id === highlightedId);
        if (match) {
          setTab(match.receiver_id === user.id ? 'received' : 'sent');
        }
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load your posts and requests.'));
    } finally {
      setLoading(false);
    }
  }, [user, highlightedId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!highlightedId && requestedTab) {
      setTab(parseTabParam(requestedTab));
    }
  }, [highlightedId, requestedTab]);

  const handleSelectTab = (nextTab: RequestsTab) => {
    setTab(nextTab);
    setSearchParams({ tab: nextTab }, { replace: true });
  };

  const handleAccept = async (req: WorkRequest) => {
    if (busyId) return;
    setBusyId(req.id);
    setError(null);
    setFeedback(null);
    try {
      await acceptWorkRequest(req.id);
      setFeedback('Request accepted. You can now manage progress in Active Work.');
      await loadAll();
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not accept request.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: WorkRequest) => {
    if (busyId) return;
    setBusyId(req.id);
    setError(null);
    setFeedback(null);
    try {
      await transitionRequestStatus(req.id, 'Rejected');
      setFeedback('Request rejected.');
      await loadAll();
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not reject request.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteWorkPost = async (job: WorkPost) => {
    if (!user || busyId) return;
    setBusyId(job.id);
    setError(null);
    setFeedback(null);
    try {
      await deleteWorkPost(job.id, user.id);
      if (job.cover_image_path) {
        void deleteUserImage(job.cover_image_path);
      }
      if (viewingJob?.id === job.id) {
        setViewingJob(null);
      }
      setFeedback(`Work post "${job.title}" deleted.`);
      await loadAll();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not delete work post.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteWorkerListing = async (listing: WorkerListing) => {
    if (!user || busyId) return;
    setBusyId(listing.id);
    setError(null);
    setFeedback(null);
    try {
      await deleteWorkerListing(listing.id, user.id);
      if (listing.cover_image_path) {
        void deleteUserImage(listing.cover_image_path);
      }
      if (viewingWorker?.id === listing.id) {
        setViewingWorker(null);
      }
      setFeedback(`Worker profile "${listing.occupation_title}" deleted.`);
      await loadAll();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not delete worker profile.'));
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
      setError(formatSupabaseError(err, 'Could not load participant contact details.'));
    } finally {
      setContactLoadingId(null);
    }
  };

  const receivedRequests = requests.filter((r) => r.receiver_id === user?.id);
  const sentRequests = requests.filter((r) => r.sender_id === user?.id);
  const totalPostsCount = workPosts.length + workerListings.length;
  const visibleRequests = tab === 'received' ? receivedRequests : sentRequests;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          {t('requests_title')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t('requests_subtitle')}</p>
      </div>

      {/* Three Clear Tabs: My Posts | Sent Requests | Received Requests */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div
          role="tablist"
          aria-label="My Requests categories"
          className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'posts'}
            onClick={() => handleSelectTab('posts')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'posts'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_my_posts')} ({totalPostsCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sent'}
            onClick={() => handleSelectTab('sent')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'sent'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_sent_requests')} ({sentRequests.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'received'}
            onClick={() => handleSelectTab('received')}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === 'received'
                ? 'bg-white text-[#1D4ED8] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t('tab_received_requests')} ({receivedRequests.length})
          </button>
        </div>

        {tab === 'posts' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingJob(null);
                setShowJobModal(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('cta_post_job')}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingWorker(null);
                setShowWorkerModal(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
              {t('cta_create_listing')}
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div className="mt-5">
          <SuccessBanner message={feedback} />
        </div>
      )}

      {error && (
        <div className="mt-5">
          <ErrorBanner message={error} onRetry={() => void loadAll()} />
        </div>
      )}

      {/* Content */}
      <div className="mt-6">
        {loading ? (
          <LoadingCards count={3} />
        ) : tab === 'posts' ? (
          totalPostsCount === 0 ? (
            <EmptyState
              title="No published posts yet"
              description="Create a work post in Find Work or a worker profile in Find Workers. Anything you publish will appear here and become visible to other members."
              actionLabel={t('cta_post_job')}
              onAction={() => {
                setEditingJob(null);
                setShowJobModal(true);
              }}
            />
          ) : (
            <div className="space-y-10">
              {/* My Work Posts */}
              <section aria-labelledby="req-my-work-posts">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <h2 id="req-my-work-posts" className="font-display text-lg font-bold text-[#0F172A]">
                    {t('section_my_job_posts')} ({workPosts.length})
                  </h2>
                  <Link
                    to="/find-work"
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    Open Find Work →
                  </Link>
                </div>

                {workPosts.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-600">
                    You have not created any work posts yet.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {workPosts.map((job) => {
                      const photoUrl = getPublicImageUrl(job.cover_image_path);
                      const locationLabel = joinUniqueParts(
                        [job.location, job.area, job.city],
                        'Location not specified'
                      );

                      return (
                        <article
                          key={job.id}
                          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="font-display text-base font-bold text-[#0F172A]">
                                {job.title}
                              </h3>
                              <StatusTag status={job.status} />
                            </div>

                            {photoUrl && (
                              <div className="mt-3 h-32 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
                                <img
                                  src={photoUrl}
                                  alt={job.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              </div>
                            )}

                            {job.description && (
                              <p className="mt-2.5 line-clamp-2 text-sm text-slate-600">
                                {job.description}
                              </p>
                            )}

                            <p className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-700">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                              <span>{locationLabel}</span>
                            </p>

                            <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2.5 text-xs text-slate-600 tabular-nums">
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
                              {privateProfile?.phone && (
                                <p className="flex items-center gap-2 pt-0.5 text-slate-700">
                                  <Phone className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                                  <span>
                                    <strong className="text-[#0F172A]">Contact No.:</strong>{' '}
                                    <a
                                      href={toTelHref(privateProfile.phone)}
                                      className="font-mono font-semibold text-[#1D4ED8] hover:underline"
                                    >
                                      {privateProfile.phone}
                                    </a>
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                            <button
                              type="button"
                              onClick={() => setViewingJob(job)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingJob(job);
                                setShowJobModal(true);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busyId === job.id}
                              onClick={() => void handleDeleteWorkPost(job)}
                              aria-label={`Delete '${job.title}'`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* My Worker Profiles */}
              <section aria-labelledby="req-my-worker-profiles">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <h2
                    id="req-my-worker-profiles"
                    className="font-display text-lg font-bold text-[#0F172A]"
                  >
                    {t('section_my_worker_listings')} ({workerListings.length})
                  </h2>
                  <Link
                    to="/find-workers"
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    Open Find Workers →
                  </Link>
                </div>

                {workerListings.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-600">
                    You have not created any worker profiles yet.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {workerListings.map((listing) => {
                      const photoUrl = getPublicImageUrl(listing.cover_image_path);
                      const locationLabel = joinUniqueParts(
                        [listing.service_area, listing.service_city],
                        'Location not specified'
                      );

                      return (
                        <article
                          key={listing.id}
                          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="font-display text-base font-bold text-[#0F172A]">
                                  {listing.occupation_title}
                                </h3>
                                {publicProfile?.display_name && (
                                  <p className="mt-0.5 text-xs font-medium text-slate-500">
                                    {publicProfile.display_name}
                                  </p>
                                )}
                              </div>
                              <StatusTag status={listing.status} />
                            </div>

                            {photoUrl && (
                              <div className="mt-3 h-32 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
                                <img
                                  src={photoUrl}
                                  alt={listing.occupation_title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              </div>
                            )}

                            {listing.description && (
                              <p className="mt-2.5 line-clamp-2 text-sm text-slate-600">
                                {listing.description}
                              </p>
                            )}

                            {listing.experience_years > 0 && (
                              <p className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-700 tabular-nums">
                                <Briefcase className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                                <span>
                                  {listing.experience_years}{' '}
                                  {listing.experience_years === 1 ? 'year' : 'years'} experience
                                </span>
                              </p>
                            )}

                            <p className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-700">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                              <span>{locationLabel}</span>
                            </p>

                            <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2.5 text-xs text-slate-600 tabular-nums">
                              <p className="flex items-center gap-2">
                                <Calendar className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                                <span>
                                  <strong className="text-[#0F172A]">Available from:</strong>{' '}
                                  {formatReadableDate(listing.available_from, 'Flexible')}
                                </span>
                              </p>
                              <p className="pl-5.5 text-slate-500">
                                Posted: {formatReadableDate(listing.created_at)}
                              </p>
                              {privateProfile?.phone && (
                                <p className="flex items-center gap-2 pt-0.5 text-slate-700">
                                  <Phone className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                                  <span>
                                    <strong className="text-[#0F172A]">Contact No.:</strong>{' '}
                                    <a
                                      href={toTelHref(privateProfile.phone)}
                                      className="font-mono font-semibold text-[#1D4ED8] hover:underline"
                                    >
                                      {privateProfile.phone}
                                    </a>
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                            <button
                              type="button"
                              onClick={() => setViewingWorker(listing)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingWorker(listing);
                                setShowWorkerModal(true);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busyId === listing.id}
                              onClick={() => void handleDeleteWorkerListing(listing)}
                              aria-label={`Delete '${listing.occupation_title}'`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )
        ) : visibleRequests.length === 0 ? (
          <EmptyState
            title={tab === 'received' ? 'No received requests yet' : 'No sent requests yet'}
            description={
              tab === 'received'
                ? 'Work requests sent by other members for your work posts or worker profiles will appear here.'
                : 'Work requests you send in Find Work or Find Workers will appear here.'
            }
          />
        ) : (
          <div className="space-y-4">
            {visibleRequests.map((req) => {
              const isReceiver = req.receiver_id === user?.id;
              const counterparty = isReceiver ? req.sender_profile : req.receiver_profile;
              const targetTitle = req.work_post
                ? req.work_post.title
                : req.worker_listing
                  ? `${req.worker_listing.occupation_title}`
                  : 'Work Request';

              const startIso = req.requested_start_at ?? req.work_post?.start_at ?? null;
              const contact = contactsByReq[req.id];
              const isHighlighted = highlightedId === req.id;
              const actions = user ? getAllowedRequestActions(req, user.id) : null;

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
                          {req.work_post ? 'Work Application' : 'Direct Work Request'}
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
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatReadableDate(req.created_at)}
                        </span>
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

                  {startIso && (
                    <p className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>Work date: {formatReadableDate(startIso)}</span>
                    </p>
                  )}

                  {contact && (
                    <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-[#0F172A]">
                      <p className="font-semibold">Contact Details — {contact.display_name}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-4">
                        <span className="inline-flex items-center gap-1.5 font-mono">
                          <Phone className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                          {contact.phone ? (
                            <a href={toTelHref(contact.phone)} className="font-semibold text-[#1D4ED8] hover:underline">
                              {contact.phone}
                            </a>
                          ) : (
                            'Not provided'
                          )}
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
                    {actions?.canAccept && (
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleAccept(req)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Accept
                      </button>
                    )}

                    {actions?.canReject && (
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleReject(req)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Reject
                      </button>
                    )}

                    {req.status !== 'Rejected' && !contact && (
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

                    <button
                      type="button"
                      onClick={() => setDetailTarget(req)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      {t('btn_view_details')}
                    </button>

                    {isActiveWorkStatus(req.status) && (
                      <Link
                        to={`/active-work?requestId=${encodeURIComponent(req.id)}`}
                        className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                      >
                        Manage in Active Work
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}

                    {!isActiveWorkStatus(req.status) && isWorkHistoryStatus(req.status) && (
                      <Link
                        to={`/work-history?requestId=${encodeURIComponent(req.id)}`}
                        className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#1D4ED8] hover:underline"
                      >
                        View in Work History
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* View Work Post Modal */}
      {viewingJob && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 py-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-job-title"
        >
          <div className="my-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <StatusTag status={viewingJob.status} />
                  <span className="text-xs text-slate-500">
                    Posted {formatReadableDate(viewingJob.created_at)}
                  </span>
                </div>
                <h2 id="view-job-title" className="mt-2 font-display text-lg font-bold text-[#0F172A]">
                  {viewingJob.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setViewingJob(null)}
                aria-label="Close work post details"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {getPublicImageUrl(viewingJob.cover_image_path) && (
              <div className="mt-4 h-44 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
                <img
                  src={getPublicImageUrl(viewingJob.cover_image_path)!}
                  alt={viewingJob.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="mt-4 space-y-2.5 text-sm text-slate-700">
              {viewingJob.description && <p className="leading-relaxed">{viewingJob.description}</p>}
              <p>
                <strong className="text-[#0F172A]">Location:</strong>{' '}
                {joinUniqueParts([viewingJob.location, viewingJob.area, viewingJob.city], 'Not specified')}
              </p>
              <p>
                <strong className="text-[#0F172A]">Work required date:</strong>{' '}
                {formatReadableDate(viewingJob.start_at, 'Flexible')}
              </p>
              <p>
                <strong className="text-[#0F172A]">Contact No.:</strong>{' '}
                {privateProfile?.phone || 'Not provided'}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  const jobToEdit = viewingJob;
                  setViewingJob(null);
                  setEditingJob(jobToEdit);
                  setShowJobModal(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Post
              </button>
              <button
                type="button"
                onClick={() => setViewingJob(null)}
                className="h-9 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Worker Profile Modal */}
      {viewingWorker && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 py-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-worker-title"
        >
          <div className="my-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <StatusTag status={viewingWorker.status} />
                  <span className="text-xs text-slate-500">
                    Posted {formatReadableDate(viewingWorker.created_at)}
                  </span>
                </div>
                <h2 id="view-worker-title" className="mt-2 font-display text-lg font-bold text-[#0F172A]">
                  {viewingWorker.occupation_title}
                </h2>
                {publicProfile?.display_name && (
                  <p className="text-xs text-slate-500">{publicProfile.display_name}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setViewingWorker(null)}
                aria-label="Close worker profile details"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {getPublicImageUrl(viewingWorker.cover_image_path) && (
              <div className="mt-4 h-44 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
                <img
                  src={getPublicImageUrl(viewingWorker.cover_image_path)!}
                  alt={viewingWorker.occupation_title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="mt-4 space-y-2.5 text-sm text-slate-700">
              {viewingWorker.description && (
                <p className="leading-relaxed">{viewingWorker.description}</p>
              )}
              {viewingWorker.experience_years > 0 && (
                <p>
                  <strong className="text-[#0F172A]">Experience:</strong>{' '}
                  {viewingWorker.experience_years}{' '}
                  {viewingWorker.experience_years === 1 ? 'year' : 'years'}
                </p>
              )}
              <p>
                <strong className="text-[#0F172A]">Location:</strong>{' '}
                {joinUniqueParts([viewingWorker.service_area, viewingWorker.service_city], 'Not specified')}
              </p>
              <p>
                <strong className="text-[#0F172A]">Available from:</strong>{' '}
                {formatReadableDate(viewingWorker.available_from, 'Flexible')}
              </p>
              <p>
                <strong className="text-[#0F172A]">Contact No.:</strong>{' '}
                {privateProfile?.phone || 'Not provided'}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  const workerToEdit = viewingWorker;
                  setViewingWorker(null);
                  setEditingWorker(workerToEdit);
                  setShowWorkerModal(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Profile
              </button>
              <button
                type="button"
                onClick={() => setViewingWorker(null)}
                className="h-9 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Request Details Modal */}
      {detailTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="req-detail-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 id="req-detail-title" className="font-display text-lg font-bold text-[#0F172A]">
                  Request Details
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  Created {formatReadableDate(detailTarget.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                aria-label="Close request details"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-sm text-slate-700">
              <div className="flex items-center gap-2">
                <strong className="text-[#0F172A]">Status:</strong>
                <StatusTag status={detailTarget.status} />
              </div>
              <p>
                <strong className="text-[#0F172A]">Target:</strong>{' '}
                {detailTarget.work_post
                  ? detailTarget.work_post.title
                  : detailTarget.worker_listing
                    ? detailTarget.worker_listing.occupation_title
                    : 'Work Request'}
              </p>
              <p>
                <strong className="text-[#0F172A]">Sender:</strong>{' '}
                {detailTarget.sender_profile?.display_name ?? 'LOCAL JOB User'}
              </p>
              <p>
                <strong className="text-[#0F172A]">Recipient:</strong>{' '}
                {detailTarget.receiver_profile?.display_name ?? 'LOCAL JOB User'}
              </p>
              {detailTarget.message && (
                <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  {detailTarget.message}
                </div>
              )}
              {detailTarget.dispute_reason && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <strong>Reported Issue:</strong> {detailTarget.dispute_reason}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="h-9 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Work Post Modal */}
      {showJobModal && user && (
        <WorkPostFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          existingJob={editingJob}
          onClose={() => {
            setShowJobModal(false);
            setEditingJob(null);
          }}
          onSaved={(savedJob) => {
            setShowJobModal(false);
            setEditingJob(null);
            setFeedback(`Work post "${savedJob.title}" saved and published in Find Work.`);
            void loadAll();
          }}
        />
      )}

      {/* Create / Edit Worker Profile Modal */}
      {showWorkerModal && user && (
        <WorkerListingFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          existingListing={editingWorker}
          onClose={() => {
            setShowWorkerModal(false);
            setEditingWorker(null);
          }}
          onSaved={(savedWorker) => {
            setShowWorkerModal(false);
            setEditingWorker(null);
            setFeedback(
              `Worker profile "${savedWorker.occupation_title}" saved and published in Find Workers.`
            );
            void loadAll();
          }}
        />
      )}
    </div>
  );
}

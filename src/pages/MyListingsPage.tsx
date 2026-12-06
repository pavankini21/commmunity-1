import { useCallback, useEffect, useState } from 'react';
import { Edit3, PauseCircle, PlayCircle, Plus, Trash2, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  deleteWorkerListing,
  getMyWorkerListings,
  updateWorkerListing,
} from '../services/workerService';
import { deleteWorkPost, getMyWorkPosts, updateWorkPost } from '../services/jobService';
import { getPublicImageUrl, deleteUserImage } from '../services/storageService';
import {
  AVAILABILITY_MODES,
  type WorkPost,
  type WorkerListing,
} from '../types/database';
import { getRemainingVacancies } from '../utils/booking';
import { formatReadableDate } from '../utils/dates';
import { formatSupabaseError } from '../lib/errors';
import { WorkerListingFormModal } from '../features/workers/WorkerListingFormModal';
import { WorkPostFormModal } from '../features/jobs/WorkPostFormModal';
import { StatusTag } from '../components/StatusTag';
import {
  EmptyState,
  ErrorBanner,
  LoadingCards,
  SuccessBanner,
} from '../components/StateFeedback';

export function MyListingsPage() {
  const { user, publicProfile } = useAuth();
  const { t } = useLanguage();

  const [workerListings, setWorkerListings] = useState<WorkerListing[]>([]);
  const [workPosts, setWorkPosts] = useState<WorkPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showWorkerModal, setShowWorkerModal] = useState(false);
  const [editingWorker, setEditingWorker] = useState<WorkerListing | null>(null);
  const [showJobModal, setShowJobModal] = useState(false);
  const [editingJob, setEditingJob] = useState<WorkPost | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [listings, jobs] = await Promise.all([
        getMyWorkerListings(user.id),
        getMyWorkPosts(user.id),
      ]);
      setWorkerListings(listings);
      setWorkPosts(jobs);
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load your listings dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggleListingStatus = async (listing: WorkerListing) => {
    if (!user || busyId) return;
    setBusyId(listing.id);
    setError(null);
    setFeedback(null);
    const nextStatus = listing.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await updateWorkerListing(listing.id, user.id, {
        status: nextStatus,
        accepting_requests: nextStatus === 'Active',
      });
      setFeedback(
        nextStatus === 'Active'
          ? `"${listing.occupation_title}" is now Active.`
          : `"${listing.occupation_title}" has been paused.`
      );
      await loadAll();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not update listing status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteListing = async (listing: WorkerListing) => {
    if (!user || busyId) return;
    setBusyId(listing.id);
    setError(null);
    setFeedback(null);
    try {
      await deleteWorkerListing(listing.id, user.id);
      if (listing.cover_image_path) {
        void deleteUserImage(listing.cover_image_path);
      }
      setFeedback(`Worker profile "${listing.occupation_title}" deleted. Your account remains active.`);
      await loadAll();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not delete worker profile.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateJobStatus = async (
    job: WorkPost,
    nextStatus: 'Closed' | 'Cancelled' | 'Open'
  ) => {
    if (!user || busyId) return;
    setBusyId(job.id);
    setError(null);
    setFeedback(null);
    try {
      await updateWorkPost(job.id, user.id, { status: nextStatus });
      setFeedback(`Work post "${job.title}" marked as ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not update work post status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteJob = async (job: WorkPost) => {
    if (!user || busyId) return;
    setBusyId(job.id);
    setError(null);
    setFeedback(null);
    try {
      await deleteWorkPost(job.id, user.id);
      if (job.cover_image_path) {
        void deleteUserImage(job.cover_image_path);
      }
      setFeedback(`Work post "${job.title}" deleted.`);
      await loadAll();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not delete work post.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          {t('my_listings_title')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t('my_listings_subtitle')}</p>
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

      {loading ? (
        <div className="mt-6">
          <LoadingCards count={4} />
        </div>
      ) : (
        <div className="mt-8 space-y-12">
          {/* Section 1: My Worker Profiles */}
          <section aria-labelledby="my-workers-heading">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center">
              <div>
                <h2 id="my-workers-heading" className="font-display text-xl font-bold text-[#0F172A]">
                  {t('section_my_worker_listings')} ({workerListings.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Add multiple different trades under your single LOCAL JOB account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingWorker(null);
                  setShowWorkerModal(true);
                }}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('cta_create_listing')}
              </button>
            </div>

            {workerListings.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No worker profiles yet"
                  description="Create a worker profile for your trade so local hirers can discover and send you work requests."
                  actionLabel={t('cta_create_listing')}
                  onAction={() => {
                    setEditingWorker(null);
                    setShowWorkerModal(true);
                  }}
                />
              </div>
            ) : (
              <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {workerListings.map((listing) => {
                  const photoUrl = getPublicImageUrl(listing.cover_image_path);
                  const availLabel =
                    AVAILABILITY_MODES.find((a) => a.value === listing.availability_mode)?.label ??
                    listing.availability_mode;

                  return (
                    <article
                      key={listing.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#1D4ED8]">
                              {listing.trade_category}
                            </p>
                            <h3 className="mt-0.5 font-display text-base font-bold text-[#0F172A]">
                              {listing.occupation_title}
                            </h3>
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

                        <p className="mt-3 text-xs font-medium text-slate-700 tabular-nums">
                          {listing.experience_years} yrs experience · {availLabel}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          {[listing.service_area, listing.service_city].filter(Boolean).join(', ')} ({listing.service_radius_km} km)
                        </p>
                        <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
                          Available from: <span className="font-medium text-slate-800">{formatReadableDate(listing.available_from, 'Not specified')}</span> · Posted {formatReadableDate(listing.created_at)}
                        </p>
                        {listing.skills.length > 0 && (
                          <p className="mt-2 text-xs text-slate-600">
                            <span className="font-semibold text-slate-800">Skills:</span>{' '}
                            {listing.skills.join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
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
                          onClick={() => void handleToggleListingStatus(listing)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          {listing.status === 'Active' ? (
                            <>
                              <PauseCircle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                              Pause
                            </>
                          ) : (
                            <>
                              <PlayCircle className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              Reactivate
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={busyId === listing.id}
                          onClick={() => void handleDeleteListing(listing)}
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

          {/* Section 2: My Work Posts */}
          <section aria-labelledby="my-jobs-heading">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center">
              <div>
                <h2 id="my-jobs-heading" className="font-display text-xl font-bold text-[#0F172A]">
                  {t('section_my_job_posts')} ({workPosts.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Track open worker vacancies, schedule details, and status for your posted work requirements.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingJob(null);
                  setShowJobModal(true);
                }}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('cta_post_job')}
              </button>
            </div>

            {workPosts.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No work posts yet"
                  description="Post a work requirement when you need one or more local workers."
                  actionLabel={t('cta_post_job')}
                  onAction={() => {
                    setEditingJob(null);
                    setShowJobModal(true);
                  }}
                />
              </div>
            ) : (
              <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {workPosts.map((job) => {
                  const remaining = getRemainingVacancies(job.workers_required, job.filled_count);
                  const jobPhotoUrl = getPublicImageUrl(job.cover_image_path);
                  return (
                    <article
                      key={job.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#1D4ED8]">
                              {job.trade_category}
                            </p>
                            <h3 className="mt-0.5 font-display text-base font-bold text-[#0F172A]">
                              {job.title}
                            </h3>
                          </div>
                          <StatusTag status={job.status} />
                        </div>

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

                        <p className="mt-2 text-xs text-slate-600">
                          {[job.area, job.city].filter(Boolean).join(', ')} · Duration: {job.duration || 'Flexible'}
                        </p>
                        <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
                          Work required: <span className="font-medium text-slate-800">{formatReadableDate(job.start_at, 'Flexible')}</span> · Posted {formatReadableDate(job.created_at)}
                        </p>

                        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center text-xs tabular-nums">
                          <div>
                            <span className="block text-slate-500">Required</span>
                            <span className="font-bold text-[#0F172A]">{job.workers_required}</span>
                          </div>
                          <div>
                            <span className="block text-slate-500">Accepted</span>
                            <span className="font-bold text-emerald-700">{job.filled_count}</span>
                          </div>
                          <div>
                            <span className="block text-slate-500">Remaining</span>
                            <span className="font-bold text-[#1D4ED8]">{remaining}</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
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

                        {job.status === 'Open' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === job.id}
                              onClick={() => void handleUpdateJobStatus(job, 'Closed')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                            >
                              Close
                            </button>
                            <button
                              type="button"
                              disabled={busyId === job.id}
                              onClick={() => void handleUpdateJobStatus(job, 'Cancelled')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Cancel
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          disabled={busyId === job.id}
                          onClick={() => void handleDeleteJob(job)}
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
        </div>
      )}

      {showWorkerModal && user && (
        <WorkerListingFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          existingListing={editingWorker}
          onClose={() => {
            setShowWorkerModal(false);
            setEditingWorker(null);
          }}
          onSaved={() => {
            setShowWorkerModal(false);
            setEditingWorker(null);
            setFeedback('Worker profile saved.');
            void loadAll();
          }}
        />
      )}

      {showJobModal && user && (
        <WorkPostFormModal
          userId={user.id}
          defaultCity={publicProfile?.city ?? ''}
          existingJob={editingJob}
          onClose={() => {
            setShowJobModal(false);
            setEditingJob(null);
          }}
          onSaved={() => {
            setShowJobModal(false);
            setEditingJob(null);
            setFeedback('Work post saved.');
            void loadAll();
          }}
        />
      )}
    </div>
  );
}

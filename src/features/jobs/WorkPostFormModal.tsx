import { useState, type FormEvent } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import {
  PAYMENT_UNITS,
  SCHEDULE_TYPES,
  TRADE_CATEGORIES,
  type PaymentUnit,
  type ScheduleType,
  type WorkPost,
} from '../../types/database';
import { createWorkPost, updateWorkPost } from '../../services/jobService';
import { deleteUserImage } from '../../services/storageService';
import {
  buildWorkerPaymentBreakdown,
  formatJobPostConfirmation,
} from '../../utils/payment';
import {
  parseSkillsInput,
  validatePaymentAmount,
  validateScheduleWindow,
  validateWorkersRequired,
} from '../../utils/validation';
import { formatSupabaseError } from '../../lib/errors';
import { ImageUploadField } from '../../components/ImageUploadField';
import { ErrorBanner } from '../../components/StateFeedback';

interface WorkPostFormModalProps {
  userId: string;
  defaultCity?: string;
  existingJob?: WorkPost | null;
  onClose: () => void;
  onSaved: (job: WorkPost) => void;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function WorkPostFormModal({
  userId,
  defaultCity = '',
  existingJob,
  onClose,
  onSaved,
}: WorkPostFormModalProps) {
  const isEditing = Boolean(existingJob);

  const isPresetTrade = (val?: string | null) =>
    Boolean(val && (TRADE_CATEGORIES as readonly string[]).includes(val));

  const [title, setTitle] = useState(existingJob?.title ?? '');
  const [tradeOption, setTradeOption] = useState<string>(
    existingJob
      ? isPresetTrade(existingJob.trade_category)
        ? existingJob.trade_category
        : '__custom__'
      : TRADE_CATEGORIES[0]
  );
  const [customTrade, setCustomTrade] = useState<string>(
    existingJob && !isPresetTrade(existingJob.trade_category)
      ? existingJob.trade_category
      : ''
  );
  const tradeCategory = tradeOption === '__custom__' ? customTrade.trim() : tradeOption;
  const [skillsRaw, setSkillsRaw] = useState(
    existingJob?.required_skills?.join(', ') ?? ''
  );
  const [city, setCity] = useState(existingJob?.city ?? defaultCity);
  const [area, setArea] = useState(existingJob?.area ?? '');
  const [location, setLocation] = useState(existingJob?.location ?? '');
  const [paymentAmount, setPaymentAmount] = useState(
    existingJob ? String(existingJob.payment_amount_per_worker) : ''
  );
  const [paymentUnit, setPaymentUnit] = useState<PaymentUnit>(
    existingJob?.payment_unit ?? 'per_day'
  );
  const [workersRequired, setWorkersRequired] = useState(
    String(existingJob?.workers_required ?? 1)
  );
  const [duration, setDuration] = useState(existingJob?.duration ?? '');
  const [scheduleType, setScheduleType] = useState<ScheduleType>(
    existingJob?.schedule_type ?? 'flexible'
  );
  const [startAtLocal, setStartAtLocal] = useState(
    toDatetimeLocalValue(existingJob?.start_at)
  );
  const [endAtLocal, setEndAtLocal] = useState(
    toDatetimeLocalValue(existingJob?.end_at)
  );
  const [coverImagePath, setCoverImagePath] = useState<string | null>(
    existingJob?.cover_image_path ?? null
  );
  const [newlyUploadedPath, setNewlyUploadedPath] = useState<string | null>(null);
  const [description, setDescription] = useState(existingJob?.description ?? '');

  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountCheck = validatePaymentAmount(paymentAmount);
  const workersCheck = validateWorkersRequired(workersRequired);
  const canPreviewBreakdown =
    amountCheck.valid &&
    amountCheck.value !== undefined &&
    workersCheck.valid &&
    workersCheck.value !== undefined;

  const breakdown = canPreviewBreakdown
    ? buildWorkerPaymentBreakdown(amountCheck.value!, workersCheck.value!, paymentUnit)
    : null;
  const confirmationText = canPreviewBreakdown
    ? formatJobPostConfirmation(amountCheck.value!, workersCheck.value!, paymentUnit)
    : null;

  const validateBeforeConfirm = (): {
    amount: number;
    workers: number;
    startIso: string | null;
    endIso: string | null;
  } | null => {
    if (title.trim().length < 3) {
      setError('Please enter a clear job title (at least 3 characters).');
      return null;
    }
    if (tradeOption === '__custom__' && customTrade.trim().length < 2) {
      setError('Please specify the type of work needed (at least 2 characters).');
      return null;
    }
    if (city.trim().length < 2) {
      setError('Please enter the job city.');
      return null;
    }
    if (!amountCheck.valid || amountCheck.value === undefined) {
      setError(amountCheck.error ?? 'Invalid payment amount.');
      return null;
    }
    if (!workersCheck.valid || workersCheck.value === undefined) {
      setError(workersCheck.error ?? 'Invalid workers count.');
      return null;
    }
    if (existingJob && workersCheck.value < existingJob.filled_count) {
      setError(
        `Workers required cannot be less than already accepted workers (${existingJob.filled_count}).`
      );
      return null;
    }

    const startIso = startAtLocal ? new Date(startAtLocal).toISOString() : null;
    const endIso = endAtLocal ? new Date(endAtLocal).toISOString() : null;
    if (scheduleType === 'scheduled' && (!startIso || !endIso)) {
      setError('Please provide both start and end date/time for a scheduled job.');
      return null;
    }
    const scheduleCheck = validateScheduleWindow(startIso, endIso);
    if (!scheduleCheck.valid) {
      setError(scheduleCheck.error ?? 'Invalid schedule window.');
      return null;
    }

    return {
      amount: amountCheck.value,
      workers: workersCheck.value,
      startIso,
      endIso,
    };
  };

  const handleReviewSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const validated = validateBeforeConfirm();
    if (!validated) return;
    setConfirming(true);
  };

  const handleImageUploaded = (nextPath: string | null) => {
    if (newlyUploadedPath && newlyUploadedPath !== nextPath) {
      void deleteUserImage(newlyUploadedPath);
    }
    setNewlyUploadedPath(nextPath);
    setCoverImagePath(nextPath);
  };

  const handleConfirmSave = async () => {
    if (submitting) return;
    setError(null);
    const validated = validateBeforeConfirm();
    if (!validated) {
      setConfirming(false);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        trade_category: tradeCategory,
        required_skills: parseSkillsInput(skillsRaw),
        location: location.trim() || [area.trim(), city.trim()].filter(Boolean).join(', '),
        city: city.trim(),
        area: area.trim(),
        payment_amount_per_worker: validated.amount,
        payment_unit: paymentUnit,
        duration: duration.trim() || 'Flexible',
        workers_required: validated.workers,
        schedule_type: scheduleType,
        start_at: validated.startIso,
        end_at: validated.endIso,
        cover_image_path: coverImagePath,
      };

      const saved =
        isEditing && existingJob
          ? await updateWorkPost(existingJob.id, userId, payload)
          : await createWorkPost(userId, payload);

      if (
        isEditing &&
        existingJob?.cover_image_path &&
        existingJob.cover_image_path !== coverImagePath
      ) {
        void deleteUserImage(existingJob.cover_image_path);
      }

      onSaved(saved);
    } catch (err) {
      if (newlyUploadedPath && newlyUploadedPath !== existingJob?.cover_image_path) {
        void deleteUserImage(newlyUploadedPath);
        setNewlyUploadedPath(null);
      }
      setError(formatSupabaseError(err, 'Could not save job post.'));
      setConfirming(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-modal-title"
    >
      <div className="my-8 w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h2 id="job-modal-title" className="font-display text-xl font-bold text-[#0F172A]">
            {isEditing ? 'Edit Job Post' : 'Post a Job Requirement'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job post form"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        {confirming && confirmationText ? (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F172A]">
                    Confirm Per-Worker Payment Before Posting
                  </h3>
                  <p className="mt-2 text-sm font-semibold text-[#0F172A] tabular-nums">
                    {confirmationText}
                  </p>
                  {breakdown && (
                    <ul className="mt-3 space-y-1 text-xs text-slate-700 tabular-nums">
                      {breakdown.workerLines.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-semibold text-[#0F172A]">{title}</p>
              <p className="mt-1 text-xs text-slate-600">
                {tradeCategory} · {area ? `${area}, ` : ''}
                {city} · Duration: {duration}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={submitting}
                className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Edit Details
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                disabled={submitting}
                className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {submitting ? 'Saving...' : isEditing ? 'Confirm & Save Job' : 'Confirm & Post Job'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleReviewSubmit} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="jp-title" className="block text-sm font-semibold text-[#0F172A]">
                  Job Title
                </label>
                <input
                  id="jp-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Electrician required for house wiring"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="jp-trade" className="block text-sm font-semibold text-[#0F172A]">
                  Trade Category
                </label>
                <select
                  id="jp-trade"
                  value={tradeOption}
                  onChange={(e) => setTradeOption(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  {TRADE_CATEGORIES.map((trade) => (
                    <option key={trade} value={trade}>
                      {trade}
                    </option>
                  ))}
                  <option value="__custom__">Other (specify type of work)</option>
                </select>
                {tradeOption === '__custom__' && (
                  <input
                    id="jp-custom-trade"
                    type="text"
                    required
                    value={customTrade}
                    onChange={(e) => setCustomTrade(e.target.value)}
                    placeholder="Enter type of work needed (e.g. Tile Fixing, Tailor)"
                    aria-label="Specify type of work needed"
                    className="mt-2 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="jp-skills" className="block text-sm font-semibold text-[#0F172A]">
                  Required Skills (comma-separated)
                </label>
                <input
                  id="jp-skills"
                  type="text"
                  value={skillsRaw}
                  onChange={(e) => setSkillsRaw(e.target.value)}
                  placeholder="e.g. Wiring, MCB Panel, Earthing"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="jp-duration" className="block text-sm font-semibold text-[#0F172A]">
                  Estimated Duration
                </label>
                <input
                  id="jp-duration"
                  type="text"
                  required
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="e.g. 2 days, 4 hours, 1 month"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            {/* Strict Per-Worker INR Payment Block */}
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
              <p className="text-xs font-semibold text-[#1D4ED8]">
                Payment Per Worker (Indian Rupees ₹) — Every rate applies individually to each worker
              </p>

              <div className="mt-2.5 grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="jp-amount" className="block text-sm font-semibold text-[#0F172A]">
                    Amount Per Worker (₹)
                  </label>
                  <input
                    id="jp-amount"
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder="Enter amount in ₹"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="jp-unit" className="block text-sm font-semibold text-[#0F172A]">
                    Payment Unit
                  </label>
                  <select
                    id="jp-unit"
                    value={paymentUnit}
                    onChange={(e) => setPaymentUnit(e.target.value as PaymentUnit)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  >
                    {PAYMENT_UNITS.map((unit) => (
                      <option key={unit.value} value={unit.value}>
                        {unit.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="jp-workers" className="block text-sm font-semibold text-[#0F172A]">
                    Workers Required
                  </label>
                  <input
                    id="jp-workers"
                    type="number"
                    min={existingJob ? Math.max(1, existingJob.filled_count) : 1}
                    max={100}
                    step="1"
                    required
                    value={workersRequired}
                    onChange={(e) => setWorkersRequired(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              {breakdown && (
                <div className="mt-3 rounded-lg border border-blue-200 bg-white p-3 text-xs text-slate-700 tabular-nums">
                  <p className="font-semibold text-[#0F172A]">{breakdown.perWorkerDisplay}</p>
                  <ul className="mt-1.5 space-y-0.5 text-slate-600">
                    {breakdown.workerLines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  <p className="mt-2 border-t border-slate-100 pt-1.5 text-sm font-bold text-[#1D4ED8]">
                    {breakdown.estimatedTotalDisplay}
                  </p>
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="jp-city" className="block text-sm font-semibold text-[#0F172A]">
                  City
                </label>
                <input
                  id="jp-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Mangaluru"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="jp-area" className="block text-sm font-semibold text-[#0F172A]">
                  Area / Locality
                </label>
                <input
                  id="jp-area"
                  type="text"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="e.g. Surathkal"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="jp-location" className="block text-sm font-semibold text-[#0F172A]">
                  Site Landmark (Optional)
                </label>
                <input
                  id="jp-location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Near KSRTC Bus Stand"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="jp-sched-type" className="block text-sm font-semibold text-[#0F172A]">
                  Schedule Type
                </label>
                <select
                  id="jp-sched-type"
                  value={scheduleType}
                  onChange={(e) => setScheduleType(e.target.value as ScheduleType)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  {SCHEDULE_TYPES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="jp-start" className="block text-sm font-semibold text-[#0F172A]">
                  Start Date &amp; Time {scheduleType === 'scheduled' ? '(Required)' : '(Optional)'}
                </label>
                <input
                  id="jp-start"
                  type="datetime-local"
                  value={startAtLocal}
                  onChange={(e) => setStartAtLocal(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="jp-end" className="block text-sm font-semibold text-[#0F172A]">
                  End Date &amp; Time {scheduleType === 'scheduled' ? '(Required)' : '(Optional)'}
                </label>
                <input
                  id="jp-end"
                  type="datetime-local"
                  value={endAtLocal}
                  onChange={(e) => setEndAtLocal(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <ImageUploadField
              label="Work Site / Reference Photo (Optional)"
              userId={userId}
              currentPath={coverImagePath}
              onUploaded={handleImageUploaded}
              helperText="Upload a genuine photo of the work site or repair task. JPEG, PNG, or WebP up to 5 MB."
            />

            <div>
              <label htmlFor="jp-desc" className="block text-sm font-semibold text-[#0F172A]">
                Work Description
              </label>
              <textarea
                id="jp-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe tools provided, site details, and work expectations."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF]"
              >
                Review &amp; Confirm Payment
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

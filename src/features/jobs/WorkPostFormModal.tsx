import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { WorkPost } from '../../types/database';
import { useAuth } from '../../context/AuthContext';
import { createWorkPost, updateWorkPost } from '../../services/jobService';
import { saveProfilePhone } from '../../services/profileService';
import { deleteUserImage } from '../../services/storageService';
import { validateIndianPhone } from '../../utils/validation';
import {
  extractDateInputValue,
  getTodayDateInputValue,
  toMiddayIsoFromDateInput,
  validateWorkOrAvailabilityDate,
} from '../../utils/dates';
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

export function WorkPostFormModal({
  userId,
  defaultCity = '',
  existingJob,
  onClose,
  onSaved,
}: WorkPostFormModalProps) {
  const { user, privateProfile, refreshProfiles } = useAuth();
  const isEditing = Boolean(existingJob);
  const todayStr = getTodayDateInputValue();
  const existingRequiredDate = extractDateInputValue(existingJob?.start_at);
  const initialLocation = existingJob
    ? existingJob.location || [existingJob.area, existingJob.city].filter(Boolean).join(', ')
    : defaultCity;

  const [title, setTitle] = useState(existingJob?.title ?? '');
  const [description, setDescription] = useState(existingJob?.description ?? '');
  const [locationInput, setLocationInput] = useState(initialLocation);
  const [workRequiredDate, setWorkRequiredDate] = useState(existingRequiredDate);
  const [contactPhone, setContactPhone] = useState(privateProfile?.phone ?? '');
  const [coverImagePath, setCoverImagePath] = useState<string | null>(
    existingJob?.cover_image_path ?? null
  );
  const [newlyUploadedPath, setNewlyUploadedPath] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImageUploaded = (nextPath: string | null) => {
    if (newlyUploadedPath && newlyUploadedPath !== nextPath) {
      void deleteUserImage(newlyUploadedPath);
    }
    setNewlyUploadedPath(nextPath);
    setCoverImagePath(nextPath);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (title.trim().length < 3) {
      setError('Please enter a clear work title (at least 3 characters).');
      return;
    }
    if (description.trim().length < 5) {
      setError('Please enter a short description of the work needed.');
      return;
    }
    if (locationInput.trim().length < 2) {
      setError('Please enter the work location (city or area).');
      return;
    }

    const dateCheck = validateWorkOrAvailabilityDate(workRequiredDate, {
      label: 'Work required date',
      required: true,
      existingDate: existingJob?.start_at,
      today: todayStr,
    });
    if (!dateCheck.valid) {
      setError(dateCheck.error ?? 'Please select a valid work required date.');
      return;
    }

    const startIso = toMiddayIsoFromDateInput(workRequiredDate);
    if (!startIso) {
      setError('Please select a valid work required date.');
      return;
    }

    const phoneCheck = validateIndianPhone(contactPhone);
    if (!phoneCheck.valid || !phoneCheck.normalized) {
      setError(phoneCheck.error ?? 'Please enter a valid contact number.');
      return;
    }

    const cleanLocation = locationInput.trim();
    setSubmitting(true);
    try {
      if (phoneCheck.normalized !== (privateProfile?.phone ?? '').trim()) {
        await saveProfilePhone(
          userId,
          phoneCheck.normalized,
          privateProfile?.email || user?.email || ''
        );
        await refreshProfiles();
      }

      const payload = {
        title: title.trim(),
        description: description.trim(),
        trade_category: existingJob?.trade_category || 'General Work',
        required_skills: existingJob?.required_skills ?? [],
        location: cleanLocation,
        city: cleanLocation,
        area: '',
        duration: existingJob?.duration || 'Flexible',
        workers_required: existingJob?.workers_required ?? 1,
        schedule_type: existingJob?.schedule_type ?? ('scheduled' as const),
        start_at: startIso,
        end_at: null,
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
      setError(formatSupabaseError(err, 'Could not save work post.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 py-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-modal-title"
    >
      <div className="my-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h2 id="job-modal-title" className="font-display text-xl font-bold text-[#0F172A]">
            {isEditing ? 'Edit Work Post' : 'Post a Work Requirement'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close work post form"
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="jp-title" className="block text-sm font-semibold text-[#0F172A]">
              Work Title
            </label>
            <input
              id="jp-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Electrician needed for house wiring"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="jp-desc" className="block text-sm font-semibold text-[#0F172A]">
              Short Description
            </label>
            <textarea
              id="jp-desc"
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe the work required."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="jp-location" className="block text-sm font-semibold text-[#0F172A]">
                Location
              </label>
              <input
                id="jp-location"
                type="text"
                required
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                placeholder="e.g. Kadri, Mangaluru"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="jp-required-date" className="block text-sm font-semibold text-[#0F172A]">
                Work Required Date
              </label>
              <input
                id="jp-required-date"
                type="date"
                required
                min={existingRequiredDate && existingRequiredDate < todayStr ? existingRequiredDate : todayStr}
                value={workRequiredDate}
                onChange={(e) => setWorkRequiredDate(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="jp-phone" className="block text-sm font-semibold text-[#0F172A]">
              Contact No.
            </label>
            <input
              id="jp-phone"
              type="tel"
              required
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              Auto-filled from your account profile so you do not have to re-enter it.
            </p>
          </div>

          <ImageUploadField
            label="Work Photo (Optional)"
            userId={userId}
            currentPath={coverImagePath}
            onUploaded={handleImageUploaded}
            helperText="Optional photo related to the work. JPEG, PNG, or WebP up to 5 MB."
          />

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
              disabled={submitting}
              className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Publish Work Post'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

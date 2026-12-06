import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { WorkerListing, WorkerListingStatus } from '../../types/database';
import { useAuth } from '../../context/AuthContext';
import { createWorkerListing, updateWorkerListing } from '../../services/workerService';
import { saveProfilePhone } from '../../services/profileService';
import { deleteUserImage } from '../../services/storageService';
import { validateIndianPhone } from '../../utils/validation';
import {
  getTodayDateInputValue,
  validateWorkOrAvailabilityDate,
} from '../../utils/dates';
import { formatSupabaseError } from '../../lib/errors';
import { ImageUploadField } from '../../components/ImageUploadField';
import { ErrorBanner } from '../../components/StateFeedback';

interface WorkerListingFormModalProps {
  userId: string;
  defaultCity?: string;
  existingListing?: WorkerListing | null;
  onClose: () => void;
  onSaved: (listing: WorkerListing) => void;
}

export function WorkerListingFormModal({
  userId,
  defaultCity = '',
  existingListing,
  onClose,
  onSaved,
}: WorkerListingFormModalProps) {
  const { user, privateProfile, refreshProfiles } = useAuth();
  const isEditing = Boolean(existingListing);
  const todayStr = getTodayDateInputValue();
  const initialLocation = existingListing
    ? [existingListing.service_area, existingListing.service_city].filter(Boolean).join(', ')
    : defaultCity;

  const [occupationTitle, setOccupationTitle] = useState(
    existingListing?.occupation_title ?? ''
  );
  const [description, setDescription] = useState(existingListing?.description ?? '');
  const [experienceYears, setExperienceYears] = useState(
    existingListing && existingListing.experience_years > 0
      ? String(existingListing.experience_years)
      : ''
  );
  const [locationInput, setLocationInput] = useState(initialLocation);
  const [availableFrom, setAvailableFrom] = useState(
    existingListing?.available_from ?? ''
  );
  const [contactPhone, setContactPhone] = useState(privateProfile?.phone ?? '');
  const [status, setStatus] = useState<WorkerListingStatus>(
    existingListing?.status ?? 'Active'
  );
  const [coverImagePath, setCoverImagePath] = useState<string | null>(
    existingListing?.cover_image_path ?? null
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

    if (occupationTitle.trim().length < 2) {
      setError('Please enter the type of work you do (at least 2 characters).');
      return;
    }

    const expTrimmed = experienceYears.trim();
    const expNum = expTrimmed === '' ? 0 : Number(expTrimmed);
    if (!Number.isInteger(expNum) || expNum < 0 || expNum > 70) {
      setError('Experience must be a whole number between 0 and 70 years.');
      return;
    }

    if (locationInput.trim().length < 2) {
      setError('Please enter your location (city or area).');
      return;
    }

    const availDateCheck = validateWorkOrAvailabilityDate(availableFrom, {
      label: 'Available from date',
      required: true,
      existingDate: existingListing?.available_from,
      today: todayStr,
    });
    if (!availDateCheck.valid) {
      setError(availDateCheck.error ?? 'Please select a valid available from date.');
      return;
    }

    const phoneCheck = validateIndianPhone(contactPhone);
    if (!phoneCheck.valid || !phoneCheck.normalized) {
      setError(phoneCheck.error ?? 'Please enter a valid contact number.');
      return;
    }

    const cleanRole = occupationTitle.trim();
    const cleanLocation = locationInput.trim();
    const cleanDescription = description.trim() || cleanRole;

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
        trade_category: cleanRole,
        occupation_title: cleanRole,
        skills: existingListing?.skills ?? [],
        experience_years: expNum,
        description: cleanDescription,
        service_city: cleanLocation,
        service_area: '',
        service_radius_km: existingListing?.service_radius_km ?? 10,
        availability_mode: existingListing?.availability_mode ?? ('scheduled' as const),
        accepting_requests: status === 'Active',
        available_from: availableFrom,
        cover_image_path: coverImagePath,
        status,
      };

      const saved =
        isEditing && existingListing
          ? await updateWorkerListing(existingListing.id, userId, payload)
          : await createWorkerListing(userId, payload);

      if (
        isEditing &&
        existingListing?.cover_image_path &&
        existingListing.cover_image_path !== coverImagePath
      ) {
        void deleteUserImage(existingListing.cover_image_path);
      }

      onSaved(saved);
    } catch (err) {
      if (newlyUploadedPath && newlyUploadedPath !== existingListing?.cover_image_path) {
        void deleteUserImage(newlyUploadedPath);
        setNewlyUploadedPath(null);
      }
      setError(formatSupabaseError(err, 'Failed to save worker profile.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 py-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="worker-modal-title"
    >
      <div className="my-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h2 id="worker-modal-title" className="font-display text-xl font-bold text-[#0F172A]">
            {isEditing ? 'Edit Worker Profile' : 'Create Worker Profile'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close worker profile form"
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
            <label htmlFor="wl-title" className="block text-sm font-semibold text-[#0F172A]">
              Work Role / Skill
            </label>
            <input
              id="wl-title"
              type="text"
              required
              value={occupationTitle}
              onChange={(e) => setOccupationTitle(e.target.value)}
              placeholder="e.g. Electrician, Plumber, Painter"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="wl-desc" className="block text-sm font-semibold text-[#0F172A]">
              Short Description
            </label>
            <textarea
              id="wl-desc"
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe the type of work you do."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wl-exp" className="block text-sm font-semibold text-[#0F172A]">
                Experience (Years, Optional)
              </label>
              <input
                id="wl-exp"
                type="number"
                min={0}
                max={70}
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                placeholder="e.g. 5"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-location" className="block text-sm font-semibold text-[#0F172A]">
                Location
              </label>
              <input
                id="wl-location"
                type="text"
                required
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                placeholder="e.g. Bejai, Mangaluru"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wl-date" className="block text-sm font-semibold text-[#0F172A]">
                Available From
              </label>
              <input
                id="wl-date"
                type="date"
                required
                min={
                  existingListing?.available_from && existingListing.available_from < todayStr
                    ? existingListing.available_from
                    : todayStr
                }
                value={availableFrom}
                onChange={(e) => setAvailableFrom(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            {isEditing && (
              <div>
                <label htmlFor="wl-status" className="block text-sm font-semibold text-[#0F172A]">
                  Status
                </label>
                <select
                  id="wl-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as WorkerListingStatus)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Paused</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="wl-phone" className="block text-sm font-semibold text-[#0F172A]">
              Contact No.
            </label>
            <input
              id="wl-phone"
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
            helperText="Optional photo of your work or trade. JPEG, PNG, or WebP up to 5 MB."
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
              {submitting
                ? 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Publish Worker Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

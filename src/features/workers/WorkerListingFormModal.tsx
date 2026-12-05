import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  AVAILABILITY_MODES,
  PAYMENT_UNITS,
  TRADE_CATEGORIES,
  type AvailabilityMode,
  type PaymentUnit,
  type WorkerListing,
  type WorkerListingStatus,
} from '../../types/database';
import { createWorkerListing, updateWorkerListing } from '../../services/workerService';
import { deleteUserImage } from '../../services/storageService';
import { formatPerWorkerRate } from '../../utils/payment';
import { parseSkillsInput, validatePaymentAmount } from '../../utils/validation';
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
  const isEditing = Boolean(existingListing);

  const isPresetTrade = (val?: string | null) =>
    Boolean(val && (TRADE_CATEGORIES as readonly string[]).includes(val));

  const [tradeOption, setTradeOption] = useState<string>(
    existingListing
      ? isPresetTrade(existingListing.trade_category)
        ? existingListing.trade_category
        : '__custom__'
      : TRADE_CATEGORIES[0]
  );
  const [customTrade, setCustomTrade] = useState<string>(
    existingListing && !isPresetTrade(existingListing.trade_category)
      ? existingListing.trade_category
      : ''
  );
  const tradeCategory = tradeOption === '__custom__' ? customTrade.trim() : tradeOption;
  const [occupationTitle, setOccupationTitle] = useState(
    existingListing?.occupation_title ?? ''
  );
  const [skillsRaw, setSkillsRaw] = useState(
    existingListing?.skills?.join(', ') ?? ''
  );
  const [experienceYears, setExperienceYears] = useState(
    existingListing ? String(existingListing.experience_years) : ''
  );
  const [expectedAmount, setExpectedAmount] = useState(
    existingListing ? String(existingListing.expected_amount_per_worker) : ''
  );
  const [paymentUnit, setPaymentUnit] = useState<PaymentUnit>(
    existingListing?.payment_unit ?? 'per_day'
  );
  const [serviceCity, setServiceCity] = useState(
    existingListing?.service_city ?? defaultCity
  );
  const [serviceArea, setServiceArea] = useState(existingListing?.service_area ?? '');
  const [serviceRadiusKm, setServiceRadiusKm] = useState(
    String(existingListing?.service_radius_km ?? 10)
  );
  const [availabilityMode, setAvailabilityMode] = useState<AvailabilityMode>(
    existingListing?.availability_mode ?? 'immediate'
  );
  const [acceptingRequests, setAcceptingRequests] = useState(
    existingListing?.accepting_requests ?? true
  );
  const [availableFrom, setAvailableFrom] = useState(
    existingListing?.available_from ?? ''
  );
  const [coverImagePath, setCoverImagePath] = useState<string | null>(
    existingListing?.cover_image_path ?? null
  );
  const [newlyUploadedPath, setNewlyUploadedPath] = useState<string | null>(null);
  const [description, setDescription] = useState(existingListing?.description ?? '');
  const [status, setStatus] = useState<WorkerListingStatus>(
    existingListing?.status ?? 'Active'
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedAmount = validatePaymentAmount(expectedAmount);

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

    if (tradeOption === '__custom__' && customTrade.trim().length < 2) {
      setError('Please specify the type of work you offer (at least 2 characters).');
      return;
    }
    if (occupationTitle.trim().length < 2) {
      setError('Please enter an occupation title (e.g. Residential Electrician).');
      return;
    }
    if (!parsedAmount.valid || parsedAmount.value === undefined) {
      setError(parsedAmount.error ?? 'Enter a valid expected payment in Indian Rupees.');
      return;
    }
    const expNum = Number(experienceYears);
    if (!Number.isInteger(expNum) || expNum < 0 || expNum > 70) {
      setError('Experience years must be a whole number between 0 and 70.');
      return;
    }
    if (serviceCity.trim().length < 2) {
      setError('Please enter your service city.');
      return;
    }
    const radiusNum = Number(serviceRadiusKm);
    if (!Number.isInteger(radiusNum) || radiusNum < 1 || radiusNum > 200) {
      setError('Service radius must be between 1 and 200 km.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        trade_category: tradeCategory,
        occupation_title: occupationTitle.trim(),
        skills: parseSkillsInput(skillsRaw),
        experience_years: expNum,
        description: description.trim(),
        expected_amount_per_worker: parsedAmount.value,
        payment_unit: paymentUnit,
        service_city: serviceCity.trim(),
        service_area: serviceArea.trim(),
        service_radius_km: radiusNum,
        availability_mode: availabilityMode,
        accepting_requests: acceptingRequests,
        available_from: availableFrom || null,
        cover_image_path: coverImagePath,
        status,
      };

      const saved = isEditing && existingListing
        ? await updateWorkerListing(existingListing.id, userId, payload)
        : await createWorkerListing(userId, payload);

      // Clean up replaced old image only after DB write succeeded
      if (
        isEditing &&
        existingListing?.cover_image_path &&
        existingListing.cover_image_path !== coverImagePath
      ) {
        void deleteUserImage(existingListing.cover_image_path);
      }

      onSaved(saved);
    } catch (err) {
      // Prevent orphaned newly uploaded file if DB save failed
      if (newlyUploadedPath && newlyUploadedPath !== existingListing?.cover_image_path) {
        void deleteUserImage(newlyUploadedPath);
        setNewlyUploadedPath(null);
      }
      setError(formatSupabaseError(err, 'Failed to save worker listing.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="worker-modal-title"
    >
      <div className="my-8 w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h2 id="worker-modal-title" className="font-display text-xl font-bold text-[#0F172A]">
            {isEditing ? 'Edit Worker Trade Listing' : 'Create Worker Trade Listing'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close worker listing form"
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wl-trade" className="block text-sm font-semibold text-[#0F172A]">
                Trade Category
              </label>
              <select
                id="wl-trade"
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
                  id="wl-custom-trade"
                  type="text"
                  required
                  value={customTrade}
                  onChange={(e) => setCustomTrade(e.target.value)}
                  placeholder="Enter type of work (e.g. Tile Fixing, Tailor)"
                  aria-label="Specify type of work"
                  className="mt-2 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              )}
            </div>

            <div>
              <label htmlFor="wl-title" className="block text-sm font-semibold text-[#0F172A]">
                Occupation Title
              </label>
              <input
                id="wl-title"
                type="text"
                required
                value={occupationTitle}
                onChange={(e) => setOccupationTitle(e.target.value)}
                placeholder="e.g. Licensed House Electrician"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wl-skills" className="block text-sm font-semibold text-[#0F172A]">
                Skills (comma-separated)
              </label>
              <input
                id="wl-skills"
                type="text"
                value={skillsRaw}
                onChange={(e) => setSkillsRaw(e.target.value)}
                placeholder="e.g. House wiring, Inverter setup, MCB panel"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-exp" className="block text-sm font-semibold text-[#0F172A]">
                Years of Experience
              </label>
              <input
                id="wl-exp"
                type="number"
                min={0}
                max={70}
                required
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                placeholder="0"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          {/* Expected Payment per Worker in INR */}
          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
            <p className="text-xs font-semibold text-[#1D4ED8]">
              Expected Payment Per Worker (Indian Rupees ₹)
            </p>
            <div className="mt-2.5 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="wl-amount" className="block text-sm font-semibold text-[#0F172A]">
                  Amount (₹)
                </label>
                <input
                  id="wl-amount"
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={expectedAmount}
                  onChange={(e) => setExpectedAmount(e.target.value)}
                  placeholder="Enter amount in ₹"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="wl-unit" className="block text-sm font-semibold text-[#0F172A]">
                  Payment Unit
                </label>
                <select
                  id="wl-unit"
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
            </div>
            {parsedAmount.valid && parsedAmount.value !== undefined && (
              <p className="mt-2.5 text-sm font-semibold text-[#0F172A] tabular-nums">
                Displayed Rate: {formatPerWorkerRate(parsedAmount.value, paymentUnit)}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="wl-city" className="block text-sm font-semibold text-[#0F172A]">
                Service City
              </label>
              <input
                id="wl-city"
                type="text"
                required
                value={serviceCity}
                onChange={(e) => setServiceCity(e.target.value)}
                placeholder="e.g. Mangaluru"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-area" className="block text-sm font-semibold text-[#0F172A]">
                Locality / Area
              </label>
              <input
                id="wl-area"
                type="text"
                value={serviceArea}
                onChange={(e) => setServiceArea(e.target.value)}
                placeholder="e.g. Bejai, Kadri"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-radius" className="block text-sm font-semibold text-[#0F172A]">
                Service Radius (km)
              </label>
              <input
                id="wl-radius"
                type="number"
                min={1}
                max={200}
                value={serviceRadiusKm}
                onChange={(e) => setServiceRadiusKm(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="wl-avail" className="block text-sm font-semibold text-[#0F172A]">
                Availability Mode
              </label>
              <select
                id="wl-avail"
                value={availabilityMode}
                onChange={(e) => setAvailabilityMode(e.target.value as AvailabilityMode)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              >
                {AVAILABILITY_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wl-date" className="block text-sm font-semibold text-[#0F172A]">
                Available From (Optional)
              </label>
              <input
                id="wl-date"
                type="date"
                value={availableFrom}
                onChange={(e) => setAvailableFrom(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-status" className="block text-sm font-semibold text-[#0F172A]">
                Listing Status
              </label>
              <select
                id="wl-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as WorkerListingStatus)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive (Paused)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <input
              id="wl-accepting"
              type="checkbox"
              checked={acceptingRequests}
              onChange={(e) => setAcceptingRequests(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#1D4ED8]"
            />
            <label htmlFor="wl-accepting" className="text-sm text-slate-700">
              Currently accepting hiring requests for this trade
            </label>
          </div>

          <ImageUploadField
            label="Work / Trade Photograph (Optional)"
            userId={userId}
            currentPath={coverImagePath}
            onUploaded={handleImageUploaded}
          />

          <div>
            <label htmlFor="wl-desc" className="block text-sm font-semibold text-[#0F172A]">
              Work Experience &amp; Service Details
            </label>
            <textarea
              id="wl-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the tools you carry, types of jobs handled, and service coverage."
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
              disabled={submitting}
              className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {submitting
                ? 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Publish Worker Listing'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

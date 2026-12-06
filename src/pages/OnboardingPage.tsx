import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { upsertAccountProfiles } from '../services/profileService';
import { validateIndianPhone } from '../utils/validation';
import { formatSupabaseError } from '../lib/errors';
import { ErrorBanner } from '../components/StateFeedback';

export function OnboardingPage() {
  const { user, privateProfile, publicProfile, schemaError, refreshProfiles } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState(
    publicProfile?.display_name ??
      (user?.user_metadata?.display_name as string | undefined) ??
      ''
  );
  const [phone, setPhone] = useState(
    privateProfile?.phone ?? (user?.user_metadata?.phone as string | undefined) ?? ''
  );
  const [city, setCity] = useState(publicProfile?.city ?? '');
  const [locality, setLocality] = useState(publicProfile?.locality ?? '');
  const [publicBio, setPublicBio] = useState(publicProfile?.public_bio ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [savedReady, setSavedReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (publicProfile) {
      setDisplayName((prev) => prev || publicProfile.display_name || '');
      setCity((prev) => prev || publicProfile.city || '');
      setLocality((prev) => prev || publicProfile.locality || '');
      setPublicBio((prev) => prev || publicProfile.public_bio || '');
    }
    if (privateProfile) {
      setPhone((prev) => prev || privateProfile.phone || '');
    }
  }, [publicProfile, privateProfile]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;
    setError(null);

    if (displayName.trim().length < 2) {
      setError('Please enter your display name (at least 2 characters).');
      return;
    }
    const phoneCheck = validateIndianPhone(phone);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error ?? 'Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (city.trim().length < 2) {
      setError('Please enter your city (e.g. Mangaluru, Bengaluru, Mysuru).');
      return;
    }

    setSubmitting(true);
    try {
      await upsertAccountProfiles(user.id, {
        display_name: displayName.trim(),
        phone: phoneCheck.normalized!,
        email: user.email ?? '',
        city: city.trim(),
        locality: locality.trim(),
        public_bio: publicBio.trim(),
        avatar_path: publicProfile?.avatar_path ?? null,
      });
      await refreshProfiles();
      setSavedReady(true);
    } catch (err) {
      const msg = formatSupabaseError(err, 'Could not save your profile details.');
      if (msg.includes('Permission denied') && !msg.includes('001_localjob_schema.sql')) {
        setError(
          `Permission denied while saving your profile. Please sign out and sign in again, or re-run supabase/migrations/001_localjob_schema.sql in your Supabase SQL Editor to clear older table policies. (${msg})`
        );
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="font-display text-2xl font-bold text-[#0F172A]">
          Complete Your LOCAL JOB Profile
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Your single account lets you list your own skills and hire workers whenever needed.
        </p>

        {(error || schemaError) && (
          <div className="mt-4">
            <ErrorBanner
              message={error ?? schemaError!}
              onRetry={() => {
                setError(null);
                void refreshProfiles();
              }}
            />
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="onb-name" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_full_name')}
              </label>
              <input
                id="onb-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="onb-phone" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_phone')} (Private)
              </label>
              <input
                id="onb-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="onb-city" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_city')}
              </label>
              <input
                id="onb-city"
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Mangaluru"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="onb-locality" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_locality')}
              </label>
              <input
                id="onb-locality"
                type="text"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="e.g. Kadri, Hampankatta"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="onb-bio" className="block text-sm font-semibold text-[#0F172A]">
              Short Public Summary (Optional)
            </label>
            <textarea
              id="onb-bio"
              rows={3}
              value={publicBio}
              onChange={(e) => setPublicBio(e.target.value)}
              placeholder="Briefly describe your background or the kind of work you offer or hire for."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-[#1D4ED8] px-6 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {submitting ? 'Saving Profile...' : 'Save & Continue'}
          </button>
        </form>

        {(savedReady || (publicProfile?.city && privateProfile?.phone)) && (
          <div className="mt-8 border-t border-slate-200 pt-6">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              What would you like to do first?
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              You can switch between finding work and hiring workers anytime using the top navigation.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => navigate('/find-work')}
                className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-left transition-colors hover:bg-blue-50"
              >
                <Briefcase className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                <div>
                  <span className="block font-display text-sm font-bold text-[#0F172A]">
                    {t('cta_want_work')}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    Search open jobs or publish your trade listings.
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/find-workers')}
                className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50"
              >
                <Users className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                <div>
                  <span className="block font-display text-sm font-bold text-[#0F172A]">
                    {t('cta_need_worker')}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    Browse active workers or post a new job requirement.
                  </span>
                </div>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { upsertAccountProfiles } from '../services/profileService';
import { deleteUserImage } from '../services/storageService';
import { validateIndianPhone } from '../utils/validation';
import { formatSupabaseError } from '../lib/errors';
import { ImageUploadField } from '../components/ImageUploadField';
import { ErrorBanner, SuccessBanner } from '../components/StateFeedback';

export function ProfilePage() {
  const { user, privateProfile, publicProfile, refreshProfiles, signOut } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [locality, setLocality] = useState('');
  const [publicBio, setPublicBio] = useState('');
  const [avatarPath, setAvatarPath] = useState<string | null>(null);
  const [newlyUploadedPath, setNewlyUploadedPath] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(publicProfile?.display_name ?? '');
    setCity(publicProfile?.city ?? '');
    setLocality(publicProfile?.locality ?? '');
    setPublicBio(publicProfile?.public_bio ?? '');
    setAvatarPath(publicProfile?.avatar_path ?? null);
    setPhone(privateProfile?.phone ?? '');
  }, [publicProfile, privateProfile]);

  const handleAvatarUploaded = (nextPath: string | null) => {
    if (newlyUploadedPath && newlyUploadedPath !== nextPath) {
      void deleteUserImage(newlyUploadedPath);
    }
    setNewlyUploadedPath(nextPath);
    setAvatarPath(nextPath);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;
    setError(null);
    setSuccess(null);

    if (displayName.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    const phoneCheck = validateIndianPhone(phone);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error ?? 'Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (city.trim().length < 2) {
      setError('Please enter your city.');
      return;
    }

    const previousAvatar = publicProfile?.avatar_path ?? null;
    setSubmitting(true);
    try {
      await upsertAccountProfiles(user.id, {
        display_name: displayName.trim(),
        phone: phoneCheck.normalized!,
        email: user.email ?? '',
        city: city.trim(),
        locality: locality.trim(),
        public_bio: publicBio.trim(),
        avatar_path: avatarPath,
      });

      if (previousAvatar && previousAvatar !== avatarPath) {
        void deleteUserImage(previousAvatar);
      }
      setNewlyUploadedPath(null);
      await refreshProfiles();
      setSuccess('Profile and contact settings updated.');
    } catch (err) {
      if (newlyUploadedPath && newlyUploadedPath !== previousAvatar) {
        void deleteUserImage(newlyUploadedPath);
        setNewlyUploadedPath(null);
      }
      setError(formatSupabaseError(err, 'Could not update profile.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            {t('profile_title')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t('profile_subtitle')}</p>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {t('nav_sign_out')}
        </button>
      </div>

      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <p className="text-xs font-semibold text-slate-500">Account Email (Private)</p>
            <p className="mt-0.5 text-sm font-semibold text-[#0F172A]">{user?.email}</p>
          </div>

          <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 tabular-nums">
            <Award className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            {publicProfile?.verified_completed_count ?? 0} Verified Completed Jobs
          </div>
        </div>

        {error && (
          <div className="mt-5">
            <ErrorBanner message={error} />
          </div>
        )}
        {success && (
          <div className="mt-5">
            <SuccessBanner message={success} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {user && (
            <ImageUploadField
              label="Profile Photo (Public)"
              userId={user.id}
              currentPath={avatarPath}
              onUploaded={handleAvatarUploaded}
              helperText="Displayed on your public worker and hirer cards. JPEG, PNG, or WebP up to 5 MB."
            />
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prof-name" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_full_name')} (Public)
              </label>
              <input
                id="prof-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prof-phone" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_phone')}
              </label>
              <input
                id="prof-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Single-entry contact number. Updates apply automatically to your worker profiles, work posts, and requests.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prof-city" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_city')}
              </label>
              <input
                id="prof-city"
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prof-locality" className="block text-sm font-semibold text-[#0F172A]">
                {t('auth_locality')}
              </label>
              <input
                id="prof-locality"
                type="text"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prof-bio" className="block text-sm font-semibold text-[#0F172A]">
              Public Bio
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              value={publicBio}
              onChange={(e) => setPublicBio(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

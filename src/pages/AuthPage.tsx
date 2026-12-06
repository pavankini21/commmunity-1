import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, Mail, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { validateIndianPhone } from '../utils/validation';
import { SupabaseSetupNotice } from '../components/SupabaseSetupNotice';
import { ErrorBanner, SuccessBanner } from '../components/StateFeedback';

type AuthMode = 'signin' | 'signup' | 'forgot';

export function AuthPage() {
  const { isConfigured, user, loading } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from || '/find-work';

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!isConfigured) {
    return <SupabaseSetupNotice />;
  }

  if (!loading && user) {
    return <Navigate to={fromPath} replace />;
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setSuccess(null);
    setNeedsConfirmation(false);
  };

  const handleResendConfirmation = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || resending) return;
    setResending(true);
    setError(null);
    try {
      const client = requireSupabase();
      const { error: resendErr } = await client.auth.resend({
        type: 'signup',
        email: trimmedEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/onboarding`,
        },
      });
      if (resendErr) throw resendErr;
      setSuccess(
        `Verification link re-sent to ${trimmedEmail}. Please check your inbox and spam folder.`
      );
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not resend verification email.'));
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);
    setNeedsConfirmation(false);

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const client = requireSupabase();

      if (mode === 'signin') {
        if (!password) {
          setError('Please enter your password.');
          return;
        }
        const { error: signInErr } = await client.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInErr) throw signInErr;
        navigate(fromPath, { replace: true });
      } else if (mode === 'signup') {
        if (displayName.trim().length < 2) {
          setError('Please enter your full name (at least 2 characters).');
          return;
        }
        const phoneCheck = validateIndianPhone(phone);
        if (!phoneCheck.valid) {
          setError(phoneCheck.error ?? 'Enter a valid mobile number.');
          return;
        }
        if (password.length < 6) {
          setError('Password must be at least 6 characters long.');
          return;
        }

        const { data, error: signUpErr } = await client.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/onboarding`,
            data: {
              display_name: displayName.trim(),
              phone: phoneCheck.normalized,
            },
          },
        });
        if (signUpErr) throw signUpErr;

        // Supabase returns empty identities if the email is already registered when email confirmation is enabled
        if (data.user && data.user.identities && data.user.identities.length === 0) {
          setError('An account with this email already exists. Please sign in instead.');
          return;
        }

        if (data.session) {
          navigate('/onboarding', { replace: true });
        } else {
          setNeedsConfirmation(true);
          setSuccess(
            'Account created. Please check your email inbox and click the confirmation link to activate your account before signing in.'
          );
        }
      } else {
        const { error: resetErr } = await client.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (resetErr) throw resetErr;
        setSuccess(
          'Password reset instructions have been sent to your email address if an account exists.'
        );
      }
    } catch (err) {
      const formatted = formatSupabaseError(err);
      if (formatted.toLowerCase().includes('confirm your email')) {
        setNeedsConfirmation(true);
      }
      setError(formatted);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <p className="text-xs font-semibold tracking-wide text-[#1D4ED8]">{t('brand')}</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#0F172A]">
            {mode === 'signin'
              ? t('auth_sign_in_title')
              : mode === 'signup'
                ? t('auth_sign_up_title')
                : t('auth_forgot_title')}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            One account lets you both search for work and hire local workers.
          </p>
        </div>

        {error && (
          <div className="mb-4">
            <ErrorBanner message={error} />
          </div>
        )}
        {success && (
          <div className="mb-4">
            <SuccessBanner message={success} />
          </div>
        )}
        {needsConfirmation && mode !== 'forgot' && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-slate-700">
            <span>Didn&apos;t receive the confirmation email?</span>
            <button
              type="button"
              disabled={resending}
              onClick={() => void handleResendConfirmation()}
              className="font-semibold text-[#1D4ED8] hover:underline disabled:opacity-60 whitespace-nowrap"
            >
              {resending ? 'Sending...' : 'Resend link'}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {mode === 'signup' && (
            <>
              <div>
                <label htmlFor="auth-name" className="block text-sm font-semibold text-[#0F172A]">
                  {t('auth_full_name')}
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your full name"
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="auth-phone" className="block text-sm font-semibold text-[#0F172A]">
                  {t('auth_phone')}
                </label>
                <input
                  id="auth-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Saved once in your profile and automatically used across your listings and requests.
                </p>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-sm font-semibold text-[#0F172A]">
              {t('auth_email')}
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-sm font-semibold text-[#0F172A]">
                  {t('auth_password')}
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    {t('auth_forgot_link')}
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                required
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {mode === 'signin' ? (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            ) : mode === 'signup' ? (
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mail className="h-4 w-4" aria-hidden="true" />
            )}
            {submitting
              ? 'Please wait...'
              : mode === 'signin'
                ? t('auth_submit_sign_in')
                : mode === 'signup'
                  ? t('auth_submit_sign_up')
                  : t('auth_send_reset')}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-100 pt-4 text-center text-sm">
          {mode === 'signin' ? (
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className="font-semibold text-[#1D4ED8] hover:underline"
            >
              {t('auth_switch_to_signup')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="inline-flex items-center gap-1.5 font-semibold text-[#1D4ED8] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t('auth_switch_to_signin')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

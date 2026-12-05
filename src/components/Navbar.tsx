import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Menu, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { LANGUAGE_LABELS, type Language } from '../i18n/translations';

export function Navbar() {
  const { user, publicProfile, unreadNotifications, signOut } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { to: '/', label: t('nav_home') },
    { to: '/find-work', label: t('nav_find_work') },
    { to: '/find-workers', label: t('nav_find_workers') },
    { to: '/requests', label: t('nav_requests') },
    { to: '/my-listings', label: t('nav_my_listings') },
  ];

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  const handleSignOut = async () => {
    await signOut();
    setMobileOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single clean wordmark */}
        <Link
          to="/"
          className="font-display text-xl font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1D4ED8]"
        >
          {t('brand')}
        </Link>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-6">
          {navLinks.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 py-1 border-b-2 ${
                isActive(item.to)
                  ? 'border-[#1D4ED8] text-[#1D4ED8]'
                  : 'border-transparent text-slate-600 hover:text-[#0F172A] hover:border-slate-300'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Zone 3: Language + Primary Action / Account */}
        <div className="hidden lg:flex items-center gap-3 shrink-0">
          <label htmlFor="desktop-lang-select" className="sr-only">
            Language
          </label>
          <select
            id="desktop-lang-select"
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-[#1D4ED8] focus:outline-none"
          >
            {(Object.keys(LANGUAGE_LABELS) as Language[]).map((langKey) => (
              <option key={langKey} value={langKey}>
                {LANGUAGE_LABELS[langKey]}
              </option>
            ))}
          </select>

          {user ? (
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/notifications"
                aria-label={`${t('nav_notifications')} (${unreadNotifications} unread)`}
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                  isActive('/notifications')
                    ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadNotifications > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex min-w-4 h-4 items-center justify-center rounded bg-[#1D4ED8] px-1 text-[10px] font-semibold text-white tabular-nums">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </Link>

              <Link
                to="/profile"
                className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive('/profile')
                    ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <User className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span className="max-w-[120px] truncate">
                  {publicProfile?.display_name ?? t('nav_profile')}
                </span>
              </Link>
            </div>
          ) : (
            <Link
              to="/auth"
              className="inline-flex h-9 items-center justify-center rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
            >
              {t('nav_sign_in')}
            </Link>
          )}
        </div>

        {/* Mobile menu toggle */}
        <div className="flex items-center gap-2 lg:hidden">
          {user && (
            <Link
              to="/notifications"
              aria-label={`${t('nav_notifications')} (${unreadNotifications} unread)`}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadNotifications > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex min-w-4 h-4 items-center justify-center rounded bg-[#1D4ED8] px-1 text-[10px] font-semibold text-white tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 lg:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {navLinks.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium ${
                  isActive(item.to)
                    ? 'bg-blue-50 text-[#1D4ED8]'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </Link>
            ))}
            {user && (
              <>
                <Link
                  to="/notifications"
                  onClick={() => setMobileOpen(false)}
                  className={`rounded-lg px-3 py-2.5 text-sm font-medium ${
                    isActive('/notifications')
                      ? 'bg-blue-50 text-[#1D4ED8]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t('nav_notifications')} ({unreadNotifications})
                </Link>
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className={`rounded-lg px-3 py-2.5 text-sm font-medium ${
                    isActive('/profile')
                      ? 'bg-blue-50 text-[#1D4ED8]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t('nav_profile')}
                </Link>
              </>
            )}
          </nav>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <select
              aria-label="Select interface language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700"
            >
              {(Object.keys(LANGUAGE_LABELS) as Language[]).map((langKey) => (
                <option key={langKey} value={langKey}>
                  {LANGUAGE_LABELS[langKey]}
                </option>
              ))}
            </select>

            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {t('nav_sign_out')}
              </button>
            ) : (
              <Link
                to="/auth"
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white"
              >
                {t('nav_sign_in')}
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

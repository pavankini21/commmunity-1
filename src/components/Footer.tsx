import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';

export function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div>
          <p className="font-display text-sm font-bold text-[#0F172A]">{t('brand')}</p>
          <p className="mt-1 text-xs text-slate-600">{t('footer_copy')}</p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
          <Link to="/" className="hover:text-[#1D4ED8] whitespace-nowrap">
            {t('nav_home')}
          </Link>
          <Link to="/find-work" className="hover:text-[#1D4ED8] whitespace-nowrap">
            {t('nav_find_work')}
          </Link>
          <Link to="/find-workers" className="hover:text-[#1D4ED8] whitespace-nowrap">
            {t('nav_find_workers')}
          </Link>
          <Link to="/requests" className="hover:text-[#1D4ED8] whitespace-nowrap">
            {t('nav_requests')}
          </Link>
          <Link to="/active-work" className="hover:text-[#1D4ED8] whitespace-nowrap">
            {t('nav_active_work')}
          </Link>
          <Link to="/work-history" className="hover:text-[#1D4ED8] whitespace-nowrap">
            {t('nav_work_history')}
          </Link>
        </nav>
      </div>
    </footer>
  );
}

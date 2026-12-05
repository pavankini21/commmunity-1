import { Database, ExternalLink, Terminal } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function SupabaseSetupNotice() {
  const { t } = useLanguage();

  return (
    <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-blue-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1D4ED8]">
            <Database className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl font-bold text-[#0F172A]">
              {t('supabase_missing_title')}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {t('supabase_missing_desc')}
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-4 border-t border-slate-100 pt-6 text-sm text-slate-700">
          <div className="flex items-start gap-3">
            <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#0F172A]">1. Configure environment variables</p>
              <p className="mt-1 text-slate-600">
                Create a <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">.env</code> file from{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">.env.example</code> with your Supabase Project URL and public anon key:
              </p>
              <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
{`VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key`}
              </pre>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#0F172A]">2. Run SQL migration in Supabase</p>
              <p className="mt-1 text-slate-600">
                Execute <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">supabase/migrations/001_localjob_schema.sql</code> in the Supabase SQL Editor to create tables, Row Level Security policies, atomic RPC functions, and the <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">localjob-images</code> Storage bucket.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import { useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  RefreshCw,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import migrationSql from '../../supabase/migrations/001_localjob_schema.sql?raw';

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const isMigrationAlert = message.includes('001_localjob_schema.sql');

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(migrationSql);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowSql(true);
    }
  };

  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <span>{message}</span>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100 sm:self-auto"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {t('btn_retry')}
          </button>
        )}
      </div>

      {isMigrationAlert && (
        <div className="mt-3 border-t border-rose-200 pt-3">
          <p className="text-xs text-rose-900">
            Click <strong>Copy Setup SQL</strong> below, open your Supabase project{' '}
            <strong>SQL Editor → New query</strong>, paste the SQL, click <strong>Run</strong>, then refresh this page.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 text-xs font-semibold text-white hover:bg-[#1E40AF]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied Setup SQL
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Setup SQL
                </>
              )}
            </button>

            {(() => {
              const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
              const match = url?.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i);
              const sqlEditorUrl = match
                ? `https://supabase.com/dashboard/project/${match[1]}/sql/new`
                : null;
              return sqlEditorUrl ? (
                <a
                  href={sqlEditorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50"
                >
                  Open Supabase SQL Editor
                </a>
              ) : null;
            })()}

            <button
              type="button"
              onClick={() => setShowSql((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-900 hover:bg-rose-100"
            >
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              {showSql ? 'Hide SQL Script' : 'Show SQL Script'}
            </button>
          </div>

          {showSql && (
            <textarea
              readOnly
              aria-label="Supabase setup SQL script"
              value={migrationSql}
              onFocus={(e) => e.currentTarget.select()}
              rows={8}
              className="mt-3 w-full rounded-lg border border-rose-300 bg-white p-2.5 font-mono text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
            />
          )}
        </div>
      )}
    </div>
  );
}

export function SuccessBanner({ message }: { message: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
    >
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function LoadingCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading results">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-52 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="h-4 w-24 rounded bg-slate-200" />
          <div className="mt-3 h-6 w-3/4 rounded bg-slate-200" />
          <div className="mt-2 h-4 w-1/2 rounded bg-slate-100" />
          <div className="mt-8 h-9 w-full rounded-lg bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
      <h3 className="font-display text-base font-bold text-[#0F172A]">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

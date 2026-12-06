import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService';
import type { AppNotification } from '../types/database';
import { formatSupabaseError } from '../lib/errors';
import { EmptyState, ErrorBanner, LoadingCards } from '../components/StateFeedback';

export function NotificationsPage() {
  const { user, refreshNotificationsCount } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const list = await getMyNotifications(user.id);
      setNotifications(list);
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [user, refreshNotificationsCount]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleMarkOneRead = async (n: AppNotification, navigateToRequest: boolean) => {
    if (!user) return;
    if (!n.is_read) {
      try {
        await markNotificationRead(n.id, user.id);
        setNotifications((prev) =>
          prev.map((item) => (item.id === n.id ? { ...item, is_read: true } : item))
        );
        await refreshNotificationsCount();
      } catch (err) {
        setError(formatSupabaseError(err));
      }
    }
    if (navigateToRequest && n.request_id) {
      const encodedId = encodeURIComponent(n.request_id);
      if (
        n.notification_type === 'work_started' ||
        n.notification_type === 'work_completed_submitted' ||
        n.notification_type === 'issue_reported'
      ) {
        navigate(`/active-work?requestId=${encodedId}`);
      } else if (n.notification_type === 'completion_confirmed') {
        navigate(`/work-history?requestId=${encodedId}`);
      } else {
        navigate(`/requests?requestId=${encodedId}`);
      }
    }
  };

  const handleMarkAllRead = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      await markAllNotificationsRead(user.id);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      await refreshNotificationsCount();
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not mark all notifications as read.'));
    } finally {
      setBusy(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            {t('notifications_title')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t('notifications_subtitle')}</p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleMarkAllRead()}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <CheckCheck className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            {t('btn_mark_all_read')}
          </button>
        )}
      </div>

      {error && (
        <div className="mt-5">
          <ErrorBanner message={error} onRetry={() => void loadNotifications()} />
        </div>
      )}

      <div className="mt-6 space-y-3">
        {loading ? (
          <LoadingCards count={3} />
        ) : notifications.length === 0 ? (
          <EmptyState
            title="No notifications yet"
            description="When someone applies to your job post, sends a hiring request, or updates an assignment, you will see it here."
          />
        ) : (
          notifications.map((n) => (
            <article
              key={n.id}
              className={`flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                n.is_read ? 'border-slate-200 bg-white' : 'border-blue-300 bg-blue-50/50'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    n.is_read
                      ? 'bg-slate-100 text-slate-500'
                      : 'bg-[#1D4ED8] text-white'
                  }`}
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-[#0F172A]">{n.title}</span>
                    {!n.is_read && (
                      <span className="font-semibold text-[#1D4ED8]">· Unread</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(n.created_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-700">{n.message}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkOneRead(n, false)}
                    className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Mark as read
                  </button>
                )}
                {n.request_id && (
                  <button
                    type="button"
                    onClick={() => void handleMarkOneRead(n, true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1D4ED8] px-3 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                  >
                    View Request
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}

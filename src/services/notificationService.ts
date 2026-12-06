import { ensureActiveSession, requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import type { AppNotification } from '../types/database';

export async function getMyNotifications(userId: string): Promise<AppNotification[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not load notifications.'));
  }

  return (data ?? []) as AppNotification[];
}

export async function markNotificationRead(notificationId: string, userId: string): Promise<void> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const { error } = await client
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not mark notification as read.'));
  }
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const client = requireSupabase();
  await ensureActiveSession(userId);
  const { error } = await client
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Could not mark all notifications as read.'));
  }
}

export function subscribeToUserNotifications(
  userId: string,
  onInsert: (notification: AppNotification) => void
): () => void {
  try {
    const client = requireSupabase();
    const channel = client
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.new) {
            onInsert(payload.new as AppNotification);
          }
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  } catch {
    return () => {};
  }
}

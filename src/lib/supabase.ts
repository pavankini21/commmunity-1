import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseUrl = rawSupabaseUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    (supabaseUrl.startsWith('https://') || supabaseUrl.startsWith('http://'))
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.'
    );
    this.name = 'SupabaseNotConfiguredError';
  }
}

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new SupabaseNotConfiguredError();
  }
  return supabase;
}

export async function ensureActiveSession(expectedUserId?: string): Promise<string> {
  const client = requireSupabase();
  const { data: sessionData, error: sessionErr } = await client.auth.getSession();
  let session = sessionData.session ?? null;

  const isNearExpiry =
    typeof session?.expires_at === 'number' && session.expires_at * 1000 < Date.now() + 10_000;

  if (!session || isNearExpiry) {
    const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
    if (!refreshErr && refreshed.session) {
      session = refreshed.session;
    }
  }

  if (sessionErr || !session?.user?.id || !session.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  if (expectedUserId && session.user.id !== expectedUserId) {
    throw new Error('Your active account session changed. Please refresh and sign in again.');
  }

  return session.user.id;
}


import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import {
  applyAdaptiveMutationFallback,
  createAdaptiveMutationState,
} from '../utils/supabaseCompat';
import type { PrivateProfile, PublicProfile } from '../types/database';

function normalizePublicProfile(row: PublicProfile): PublicProfile {
  return {
    ...row,
    display_name: row.display_name ?? 'LOCAL JOB User',
    avatar_path: row.avatar_path ?? null,
    city: row.city ?? '',
    locality: row.locality ?? '',
    public_bio: row.public_bio ?? '',
    verified_completed_count:
      typeof row.verified_completed_count === 'number' ? row.verified_completed_count : 0,
    updated_at: row.updated_at ?? '',
  };
}

async function executeAdaptiveTableWrite<T>(
  initialPayload: Record<string, unknown>,
  fallbackContext: { city?: string } | undefined,
  fallbackMessage: string,
  runQuery: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
): Promise<T> {
  const state = createAdaptiveMutationState({ initialPayload, kind: 'table' });
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 12; attempt++) {
    if (Object.keys(state.payload).length === 0) {
      break;
    }

    const { data, error } = await runQuery(state.payload);
    if (!error) {
      return data as T;
    }

    lastError = error;
    const adapted = applyAdaptiveMutationFallback(state, error, fallbackContext);
    if (!adapted) {
      break;
    }
  }

  throw new Error(formatSupabaseError(lastError, fallbackMessage));
}

export async function getAccountProfiles(userId: string): Promise<{
  privateProfile: PrivateProfile | null;
  publicProfile: PublicProfile | null;
}> {
  const client = requireSupabase();

  const [privateRes, publicRes] = await Promise.all([
    client.from('profiles').select('*').eq('id', userId).maybeSingle(),
    client.from('public_profiles').select('*').eq('user_id', userId).maybeSingle(),
  ]);

  if (privateRes.error) {
    throw new Error(formatSupabaseError(privateRes.error, 'Could not load private profile.'));
  }
  if (publicRes.error) {
    throw new Error(formatSupabaseError(publicRes.error, 'Could not load public profile.'));
  }

  return {
    privateProfile: privateRes.data as PrivateProfile | null,
    publicProfile: publicRes.data ? normalizePublicProfile(publicRes.data as PublicProfile) : null,
  };
}

export async function upsertAccountProfiles(
  userId: string,
  input: {
    display_name: string;
    phone: string;
    email: string;
    city: string;
    locality: string;
    public_bio: string;
    avatar_path: string | null;
  }
): Promise<{ privateProfile: PrivateProfile; publicProfile: PublicProfile }> {
  const client = requireSupabase();

  const { data: sessionData, error: sessionErr } = await client.auth.getSession();
  if (sessionErr || !sessionData.session || sessionData.session.user.id !== userId) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  const { data: existingPriv, error: checkPrivErr } = await client
    .from('profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle();

  if (checkPrivErr) {
    throw new Error(formatSupabaseError(checkPrivErr, 'Failed to check private profile.'));
  }

  const privResult = await executeAdaptiveTableWrite<PrivateProfile>(
    existingPriv
      ? {
          phone: input.phone.trim(),
          email: input.email.trim(),
        }
      : {
          id: userId,
          phone: input.phone.trim(),
          email: input.email.trim(),
        },
    { city: input.city.trim() },
    'Failed to save private profile.',
    async (payload) =>
      existingPriv
        ? await client.from('profiles').update(payload).eq('id', userId).select('*').single()
        : await client.from('profiles').insert(payload).select('*').single()
  );

  const { data: existingPub, error: checkPubErr } = await client
    .from('public_profiles')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (checkPubErr) {
    throw new Error(formatSupabaseError(checkPubErr, 'Failed to check public profile.'));
  }

  const pubResult = await executeAdaptiveTableWrite<PublicProfile>(
    existingPub
      ? {
          display_name: input.display_name.trim(),
          city: input.city.trim(),
          locality: input.locality.trim(),
          public_bio: input.public_bio.trim(),
          avatar_path: input.avatar_path,
        }
      : {
          user_id: userId,
          display_name: input.display_name.trim(),
          city: input.city.trim(),
          locality: input.locality.trim(),
          public_bio: input.public_bio.trim(),
          avatar_path: input.avatar_path,
          verified_completed_count: 0,
        },
    { city: input.city.trim() },
    'Failed to save public profile.',
    async (payload) =>
      existingPub
        ? await client
            .from('public_profiles')
            .update(payload)
            .eq('user_id', userId)
            .select('*')
            .single()
        : await client.from('public_profiles').insert(payload).select('*').single()
  );

  return {
    privateProfile: privResult,
    publicProfile: normalizePublicProfile(pubResult),
  };
}

export async function fetchPublicProfilesMap(
  userIds: string[]
): Promise<Record<string, PublicProfile>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const client = requireSupabase();
  const { data, error } = await client
    .from('public_profiles')
    .select('*')
    .in('user_id', uniqueIds);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Failed to load public user profiles.'));
  }

  const map: Record<string, PublicProfile> = {};
  for (const row of (data ?? []) as PublicProfile[]) {
    if (row.user_id) {
      map[row.user_id] = normalizePublicProfile(row);
    }
  }
  return map;
}

export async function fetchListingContactPhones(
  userIds: string[]
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const client = requireSupabase();
  const { data, error } = await client.rpc('get_listing_contact_phones', {
    p_user_ids: uniqueIds,
  });

  if (error || !Array.isArray(data)) {
    return {};
  }

  const map: Record<string, string> = {};
  for (const row of data as Array<{ user_id: string; phone: string | null }>) {
    if (row.user_id && row.phone) {
      map[row.user_id] = row.phone;
    }
  }
  return map;
}

export async function saveProfilePhone(
  userId: string,
  phone: string,
  email: string
): Promise<void> {
  const client = requireSupabase();
  const cleanPhone = phone.trim();
  const cleanEmail = email.trim();

  const { data: existing, error: checkErr } = await client
    .from('profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle();

  if (checkErr) {
    throw new Error(formatSupabaseError(checkErr, 'Could not check profile before saving phone.'));
  }

  await executeAdaptiveTableWrite<unknown>(
    existing
      ? { phone: cleanPhone, ...(cleanEmail ? { email: cleanEmail } : {}) }
      : { id: userId, phone: cleanPhone, ...(cleanEmail ? { email: cleanEmail } : {}) },
    undefined,
    'Could not save contact number to profile.',
    async (payload) =>
      existing
        ? await client.from('profiles').update(payload).eq('id', userId)
        : await client.from('profiles').insert(payload)
  );
}

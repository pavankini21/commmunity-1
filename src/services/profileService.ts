import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import type { PrivateProfile, PublicProfile } from '../types/database';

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
    publicProfile: publicRes.data as PublicProfile | null,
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

  const { data: privData, error: privErr } = await client
    .from('profiles')
    .upsert(
      {
        id: userId,
        phone: input.phone.trim(),
        email: input.email.trim(),
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();

  if (privErr) {
    throw new Error(formatSupabaseError(privErr, 'Failed to save private profile.'));
  }

  const { data: pubData, error: pubErr } = await client
    .from('public_profiles')
    .upsert(
      {
        user_id: userId,
        display_name: input.display_name.trim(),
        city: input.city.trim(),
        locality: input.locality.trim(),
        public_bio: input.public_bio.trim(),
        avatar_path: input.avatar_path,
      },
      { onConflict: 'user_id' }
    )
    .select('*')
    .single();

  if (pubErr) {
    throw new Error(formatSupabaseError(pubErr, 'Failed to save public profile.'));
  }

  return {
    privateProfile: privData as PrivateProfile,
    publicProfile: pubData as PublicProfile,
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
    .select('user_id, display_name, avatar_path, city, locality, public_bio, verified_completed_count, updated_at')
    .in('user_id', uniqueIds);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Failed to load public user profiles.'));
  }

  const map: Record<string, PublicProfile> = {};
  for (const row of (data ?? []) as PublicProfile[]) {
    map[row.user_id] = row;
  }
  return map;
}

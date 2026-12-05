import { requireSupabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { validateImageFile } from '../utils/validation';

export const STORAGE_BUCKET = 'localjob-images';

export function getPublicImageUrl(storagePath: string | null | undefined): string | null {
  if (!storagePath) return null;
  if (storagePath.startsWith('http://') || storagePath.startsWith('https://')) {
    return storagePath;
  }
  try {
    const client = requireSupabase();
    const { data } = client.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
    return data.publicUrl;
  } catch {
    return null;
  }
}

export async function uploadUserImage(
  userId: string,
  file: File
): Promise<{ path: string; publicUrl: string }> {
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const client = requireSupabase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const uniqueName = `${crypto.randomUUID()}.${ext}`;
  const storagePath = `${userId}/${uniqueName}`;

  const { error } = await client.storage.from(STORAGE_BUCKET).upload(storagePath, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, 'Failed to upload image to Supabase Storage.'));
  }

  const { data } = client.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
  return {
    path: storagePath,
    publicUrl: data.publicUrl,
  };
}

export async function deleteUserImage(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    const client = requireSupabase();
    await client.storage.from(STORAGE_BUCKET).remove([storagePath]);
  } catch {
    // Best-effort cleanup of replaced or orphaned files
  }
}

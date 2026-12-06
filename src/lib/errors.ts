export function formatSupabaseError(error: unknown, fallback = 'An unexpected error occurred.'): string {
  if (!error) return fallback;

  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);

  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  const lowerMsg = message.toLowerCase();

  if (message.includes('Failed to fetch') || message.includes('NetworkError') || lowerMsg.includes('network')) {
    return 'Network connection unavailable. Please check your internet connection and retry.';
  }
  if (message.includes('BOOKING_CONFLICT')) {
    return 'Booking conflict: This worker already has an overlapping accepted assignment across their trade listings for that time slot.';
  }
  if (message.includes('NO_VACANCY')) {
    return 'All worker vacancies for this job post have already been filled.';
  }
  if (message.includes('LISTING_UNAVAILABLE')) {
    return 'This worker profile is currently paused or not accepting requests.';
  }
  if (message.includes('SELF_REQUEST')) {
    return 'You cannot submit an application or hiring request to yourself.';
  }
  if (message.includes('CONTACT_LOCKED')) {
    return 'Contact details are unavailable for rejected requests.';
  }
  if (message.includes('idx_worker_listings_unique_active_trade')) {
    return 'You already have an active listing for this trade. Edit or pause your existing listing instead.';
  }
  if (
    message.includes('DUPLICATE_REQUEST') ||
    message.includes('idx_requests_unique_job_target') ||
    message.includes('idx_requests_unique_worker_target')
  ) {
    return 'You already have an active request for this listing.';
  }
  if (code === '23505' || lowerMsg.includes('duplicate key')) {
    return 'A duplicate record already exists. Please update the existing entry instead.';
  }
  if (
    code === '42P01' ||
    code === '42703' ||
    code === '42883' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === 'PGRST202' ||
    lowerMsg.includes('work_posts_status_check') ||
    lowerMsg.includes('worker_listings_status_check') ||
    lowerMsg.includes('work_posts_schedule_type_check') ||
    lowerMsg.includes('worker_listings_availability_mode_check') ||
    lowerMsg.includes('does not exist') ||
    lowerMsg.includes('schema cache') ||
    lowerMsg.includes('permission denied for view') ||
    lowerMsg.includes('cannot update view') ||
    lowerMsg.includes('cannot insert into view') ||
    lowerMsg.includes('permission denied for table') ||
    lowerMsg.includes('permission denied for relation') ||
    lowerMsg.includes('permission denied for function') ||
    lowerMsg.includes('permission denied for sequence') ||
    lowerMsg.includes('permission denied for schema')
  ) {
    const cleanDetail = message.trim();
    return cleanDetail
      ? `Supabase database setup is incomplete. Please run supabase/migrations/001_localjob_schema.sql in your Supabase SQL Editor, then refresh and try again. (${cleanDetail})`
      : 'Supabase database setup is incomplete. Please run supabase/migrations/001_localjob_schema.sql in your Supabase SQL Editor, then refresh and try again.';
  }
  if (message.includes('FORBIDDEN:')) {
    const reason = message.replace(/^.*?FORBIDDEN:\s*/i, '').trim();
    return reason || 'Permission denied. You are not authorized to perform this action.';
  }
  if (
    lowerMsg.includes('storage.objects') ||
    lowerMsg.includes('bucket not found') ||
    lowerMsg.includes('localjob-images')
  ) {
    const cleanDetail = message.trim();
    return `Storage upload permission denied for localjob-images. Run the Storage policy section in supabase/migrations/001_localjob_schema.sql (or add Storage → Policies in Supabase Dashboard), or save without a photo.${cleanDetail ? ` (${cleanDetail})` : ''}`;
  }
  if (code === '42501' || lowerMsg.includes('row-level security') || message.includes('FORBIDDEN')) {
    const cleanDetail = message.trim();
    return cleanDetail
      ? `Permission denied. You are not authorized to perform this action. (${cleanDetail})`
      : 'Permission denied. You are not authorized to perform this action.';
  }
  if (message.includes('Invalid login credentials')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (message.includes('Email not confirmed')) {
    return 'Please confirm your email address using the verification link sent to your inbox before signing in.';
  }
  if (message.includes('User already registered')) {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (message.includes('JWT expired') || message.includes('session_not_found')) {
    return 'Your session has expired. Please sign in again.';
  }

  return message || fallback;
}

export function isSchemaSetupError(error: unknown): boolean {
  const formatted = formatSupabaseError(error, '');
  return formatted.includes('001_localjob_schema.sql');
}

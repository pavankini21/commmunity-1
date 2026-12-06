import type {
  PublicProfile,
  WorkPost,
  WorkPostStatus,
  WorkerListing,
  WorkerListingStatus,
} from '../types/database';

function getErrorInfo(error: unknown): { code: string; message: string; details: string } {
  if (!error || typeof error !== 'object') {
    return { code: '', message: String(error ?? ''), details: '' };
  }
  const obj = error as Record<string, unknown>;
  return {
    code: typeof obj.code === 'string' ? obj.code : '',
    message: typeof obj.message === 'string' ? obj.message : '',
    details: typeof obj.details === 'string' ? obj.details : '',
  };
}

export function isCheckConstraintViolation(error: unknown, keyword?: string): boolean {
  const { code, message } = getErrorInfo(error);
  const lower = message.toLowerCase();
  const isCheck = code === '23514' || lower.includes('violates check constraint');
  if (!isCheck) return false;
  if (!keyword) return true;
  return lower.includes(keyword.toLowerCase());
}

export function extractMissingColumnName(error: unknown): string | null {
  const { code, message } = getErrorInfo(error);
  const lower = message.toLowerCase();

  if (code !== 'PGRST204' && code !== '42703' && !lower.includes('column')) {
    return null;
  }

  // PostgREST: Could not find the 'cover_image_path' column of 'work_posts' in the schema cache
  const pgrstMatch = message.match(/Could not find the '([a-zA-Z0-9_]+)' column/i);
  if (pgrstMatch) return pgrstMatch[1];

  // PostgreSQL: column "cover_image_path" of relation "work_posts" does not exist
  // or: column work_posts.location does not exist
  const pgQuotedMatch = message.match(
    /column "([a-zA-Z0-9_]+)"(?: of relation "[^"]+")? does not exist/i
  );
  if (pgQuotedMatch) return pgQuotedMatch[1];

  const pgQualifiedMatch = message.match(
    /column (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+) does not exist/i
  );
  if (pgQualifiedMatch) return pgQualifiedMatch[1];

  return null;
}

export function isSchemaQueryFallbackError(error: unknown): boolean {
  const { code, message } = getErrorInfo(error);
  const lower = message.toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST100' ||
    extractMissingColumnName(error) !== null ||
    lower.includes('failed to parse filter') ||
    lower.includes('failed to parse order')
  );
}

export function extractNotNullColumnName(error: unknown): string | null {
  const { code, message } = getErrorInfo(error);
  const lower = message.toLowerCase();
  if (code !== '23502' && !lower.includes('violates not-null constraint')) {
    return null;
  }
  const match = message.match(/null value in column "([a-zA-Z0-9_]+)"/i);
  return match ? match[1] : null;
}

export function getLegacyNotNullFallback(
  column: string,
  context?: { location?: string; city?: string; trade?: string }
): unknown {
  switch (column) {
    case 'payment_amount_per_worker':
    case 'expected_amount_per_worker':
      return 0;
    case 'currency_code':
      return 'INR';
    case 'payment_unit':
      return 'day';
    case 'duration':
      return 'Flexible';
    case 'area':
    case 'service_area':
    case 'description':
      return '';
    case 'location':
      return context?.location || context?.city || 'Local Area';
    case 'city':
    case 'service_city':
      return context?.city || context?.location || 'Local Area';
    case 'trade_category':
      return context?.trade || 'General Work';
    case 'workers_required':
      return 1;
    case 'filled_count':
      return 0;
    case 'service_radius_km':
      return 10;
    case 'experience_years':
      return 0;
    case 'accepting_requests':
      return true;
    default:
      return null;
  }
}

const PAYMENT_UNIT_FALLBACKS = [
  'day',
  'hour',
  'fixed',
  'project',
  'week',
  'month',
  'visit',
  'shift',
  'negotiable',
  'per_day',
  'per_hour',
  'per_job',
  'per_week',
  'per_month',
  'daily',
  'hourly',
  'weekly',
  'monthly',
  'work',
  'service',
  'task',
  'Hourly',
  'Daily',
  'Weekly',
  'Monthly',
  'Day',
  'Hour',
  'Fixed',
  'Project',
  'Job',
  'Per Job',
  'Per Day',
  'Per Hour',
];

const CURRENCY_FALLBACKS = ['INR', 'USD', 'inr', 'Rs'];

export interface AdaptiveMutationState {
  payload: Record<string, unknown>;
  handledTokens: Set<string>;
  statusFallbacks: Array<string | undefined>;
  statusIdx: number;
  modeField: 'availability_mode' | 'schedule_type' | null;
  modeFallbacks: Array<string | undefined>;
  modeIdx: number;
  paymentUnitIdx: number;
  currencyIdx: number;
}

export function createAdaptiveMutationState(options: {
  initialPayload: Record<string, unknown>;
  kind: 'worker' | 'work_post' | 'table';
}): AdaptiveMutationState {
  const payload = { ...options.initialPayload };

  if (options.kind === 'worker') {
    const raw = typeof payload.status === 'string' ? payload.status : '';
    const candidates: Array<string | undefined> = [
      raw ? raw.toLowerCase() : undefined,
      'active',
      'open',
      'Active',
      'Open',
      undefined,
    ];
    const deduped = candidates.filter(
      (val, idx, arr) => val !== raw && arr.indexOf(val) === idx
    );
    return {
      payload,
      handledTokens: new Set<string>(),
      statusFallbacks: deduped,
      statusIdx: 0,
      modeField: 'availability_mode',
      modeFallbacks: ['flexible', 'immediate', 'scheduled', 'weekends', undefined],
      modeIdx: 0,
      paymentUnitIdx: 0,
      currencyIdx: 0,
    };
  }

  if (options.kind === 'work_post') {
    const raw = typeof payload.status === 'string' ? payload.status : '';
    const candidates: Array<string | undefined> = [
      raw ? raw.toLowerCase() : undefined,
      'open',
      'active',
      'Open',
      'Active',
      undefined,
    ];
    const deduped = candidates.filter(
      (val, idx, arr) => val !== raw && arr.indexOf(val) === idx
    );
    return {
      payload,
      handledTokens: new Set<string>(),
      statusFallbacks: deduped,
      statusIdx: 0,
      modeField: 'schedule_type',
      modeFallbacks: ['flexible', 'immediate', 'scheduled', undefined],
      modeIdx: 0,
      paymentUnitIdx: 0,
      currencyIdx: 0,
    };
  }

  return {
    payload,
    handledTokens: new Set<string>(),
    statusFallbacks: [],
    statusIdx: 0,
    modeField: null,
    modeFallbacks: [],
    modeIdx: 0,
    paymentUnitIdx: 0,
    currencyIdx: 0,
  };
}

function consumeNextStringFallback(
  list: Array<string | undefined>,
  startIdx: number
): { value: string; nextIdx: number } | null {
  for (let i = startIdx; i < list.length; i++) {
    const val = list[i];
    if (typeof val === 'string') {
      return { value: val, nextIdx: i + 1 };
    }
  }
  return null;
}

export function applyAdaptiveMutationFallback(
  state: AdaptiveMutationState,
  error: unknown,
  context?: { location?: string; city?: string; trade?: string }
): boolean {
  const missingCol = extractMissingColumnName(error);
  if (missingCol && missingCol in state.payload && !state.handledTokens.has(`drop:${missingCol}`)) {
    state.handledTokens.add(`drop:${missingCol}`);
    delete state.payload[missingCol];
    return true;
  }

  const notNullCol = extractNotNullColumnName(error);
  if (notNullCol) {
    if (notNullCol === 'status') {
      const next = consumeNextStringFallback(state.statusFallbacks, state.statusIdx);
      if (next) {
        state.statusIdx = next.nextIdx;
        state.payload.status = next.value;
        return true;
      }
    }

    if (state.modeField && notNullCol === state.modeField) {
      const next = consumeNextStringFallback(state.modeFallbacks, state.modeIdx);
      if (next) {
        state.modeIdx = next.nextIdx;
        state.payload[state.modeField] = next.value;
        return true;
      }
    }

    if (!state.handledTokens.has(`fill:${notNullCol}`)) {
      const fallbackVal = getLegacyNotNullFallback(notNullCol, context);
      if (fallbackVal !== null) {
        state.handledTokens.add(`fill:${notNullCol}`);
        state.payload[notNullCol] = fallbackVal;
        return true;
      }
    }
  }

  if (
    (isCheckConstraintViolation(error, 'payment_unit') ||
      isCheckConstraintViolation(error, '_unit_check')) &&
    state.paymentUnitIdx < PAYMENT_UNIT_FALLBACKS.length
  ) {
    const current = state.payload.payment_unit;
    while (state.paymentUnitIdx < PAYMENT_UNIT_FALLBACKS.length) {
      const nextUnit = PAYMENT_UNIT_FALLBACKS[state.paymentUnitIdx++];
      if (nextUnit !== current) {
        state.payload.payment_unit = nextUnit;
        return true;
      }
    }
  }

  if (
    isCheckConstraintViolation(error, 'currency') &&
    state.currencyIdx < CURRENCY_FALLBACKS.length
  ) {
    const current = state.payload.currency_code;
    while (state.currencyIdx < CURRENCY_FALLBACKS.length) {
      const nextCurr = CURRENCY_FALLBACKS[state.currencyIdx++];
      if (nextCurr !== current) {
        state.payload.currency_code = nextCurr;
        return true;
      }
    }
  }

  if (isCheckConstraintViolation(error, 'status') && state.statusIdx < state.statusFallbacks.length) {
    const nextStatus = state.statusFallbacks[state.statusIdx++];
    if (nextStatus === undefined) {
      delete state.payload.status;
    } else {
      state.payload.status = nextStatus;
    }
    return true;
  }

  if (
    state.modeField &&
    isCheckConstraintViolation(error, state.modeField) &&
    state.modeIdx < state.modeFallbacks.length
  ) {
    const nextMode = state.modeFallbacks[state.modeIdx++];
    if (nextMode === undefined) {
      delete state.payload[state.modeField];
    } else {
      state.payload[state.modeField] = nextMode;
    }
    return true;
  }

  for (const moneyCol of ['payment_amount_per_worker', 'expected_amount_per_worker'] as const) {
    if (
      isCheckConstraintViolation(error, moneyCol) &&
      !state.handledTokens.has(`bump:${moneyCol}`)
    ) {
      state.handledTokens.add(`bump:${moneyCol}`);
      state.payload[moneyCol] = 1;
      return true;
    }
  }

  if (
    isCheckConstraintViolation(error, 'experience_years') &&
    state.payload.experience_years === 0 &&
    !state.handledTokens.has('bump:experience_years')
  ) {
    state.handledTokens.add('bump:experience_years');
    state.payload.experience_years = 1;
    return true;
  }

  if (
    isCheckConstraintViolation(error, 'service_radius_km') &&
    !state.handledTokens.has('bump:service_radius_km')
  ) {
    state.handledTokens.add('bump:service_radius_km');
    state.payload.service_radius_km = 5;
    return true;
  }

  for (const textCol of ['area', 'service_area', 'location', 'duration'] as const) {
    if (
      isCheckConstraintViolation(error, textCol) &&
      !state.handledTokens.has(`fillCheck:${textCol}`)
    ) {
      state.handledTokens.add(`fillCheck:${textCol}`);
      state.payload[textCol] = textCol === 'duration' ? 'Flexible' : context?.city || 'Local Area';
      return true;
    }
  }

  if (
    isCheckConstraintViolation(error, 'description') &&
    !state.handledTokens.has('pad:description')
  ) {
    state.handledTokens.add('pad:description');
    const current = String(state.payload.description ?? '').trim();
    state.payload.description = current
      ? `${current} (Local work listing)`
      : 'Local work available.';
    return true;
  }

  // Last-resort generic check constraint (only when constraint doesn't name another known column)
  const { message } = getErrorInfo(error);
  const lower = message.toLowerCase();
  const namesKnownNonStatusColumn = [
    'payment_unit',
    'currency',
    'payment_amount',
    'expected_amount',
    'availability_mode',
    'schedule_type',
    'experience_years',
    'service_radius',
    'workers_required',
    'description',
    'location',
    'city',
    'area',
    'duration',
    'title',
  ].some((kw) => lower.includes(kw));

  if (
    !namesKnownNonStatusColumn &&
    isCheckConstraintViolation(error) &&
    state.statusIdx < state.statusFallbacks.length
  ) {
    const nextStatus = state.statusFallbacks[state.statusIdx++];
    if (nextStatus === undefined) {
      delete state.payload.status;
    } else {
      state.payload.status = nextStatus;
    }
    return true;
  }

  return false;
}

export function normalizeWorkPostStatus(raw: string | null | undefined): WorkPostStatus {
  const normalized = (raw ?? '').trim().toLowerCase();
  switch (normalized) {
    case 'open':
    case 'active':
      return 'Open';
    case 'filled':
      return 'Filled';
    case 'closed':
      return 'Closed';
    case 'cancelled':
    case 'canceled':
      return 'Cancelled';
    case 'in progress':
    case 'in_progress':
      return 'In Progress';
    case 'completed':
      return 'Completed';
    default:
      return 'Open';
  }
}

export function normalizeWorkerListingStatus(raw: string | null | undefined): WorkerListingStatus {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'inactive' || normalized === 'paused' || normalized === 'closed') {
    return 'Inactive';
  }
  return 'Active';
}

export function filterWorkersFallback(
  rows: WorkerListing[],
  options: {
    currentUserId: string;
    q?: string;
    profilesMap?: Record<string, PublicProfile>;
  }
): WorkerListing[] {
  const needle = (options.q ?? '').trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (row.user_id === options.currentUserId) return false;
    if (normalizeWorkerListingStatus(row.status) !== 'Active') return false;
    if (row.accepting_requests === false) return false;

    if (!needle) return true;
    const displayName = options.profilesMap?.[row.user_id]?.display_name ?? '';
    const haystack = [
      displayName,
      row.occupation_title,
      row.description,
      row.trade_category,
      row.service_city,
      row.service_area,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });

  return filtered.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}

export function filterWorkPostsFallback(
  rows: WorkPost[],
  options: {
    currentUserId: string;
    q?: string;
  }
): WorkPost[] {
  const needle = (options.q ?? '').trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (row.user_id === options.currentUserId) return false;
    if (normalizeWorkPostStatus(row.status) !== 'Open') return false;
    if ((row.filled_count ?? 0) >= (row.workers_required ?? 1)) return false;

    if (!needle) return true;
    const haystack = [
      row.title,
      row.description,
      row.trade_category,
      row.location,
      row.city,
      row.area,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });

  return filtered.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}

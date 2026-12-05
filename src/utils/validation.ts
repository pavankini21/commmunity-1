export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export function validatePaymentAmount(raw: string | number): {
  valid: boolean;
  value?: number;
  error?: string;
} {
  const str = typeof raw === 'number' ? String(raw) : raw.trim();
  if (!str) {
    return { valid: false, error: 'Please enter a payment amount in Indian Rupees (₹).' };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    return {
      valid: false,
      error: 'Enter a valid positive amount with up to 2 decimal places (no negative values or symbols).',
    };
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: 'Payment amount must be greater than ₹0.' };
  }
  if (num > 10_000_000) {
    return { valid: false, error: 'Payment amount exceeds maximum allowed limit.' };
  }
  return { valid: true, value: Math.round(num * 100) / 100 };
}

export function validateWorkersRequired(raw: string | number): {
  valid: boolean;
  value?: number;
  error?: string;
} {
  const str = typeof raw === 'number' ? String(raw) : raw.trim();
  if (!/^\d+$/.test(str)) {
    return { valid: false, error: 'Workers required must be a whole number.' };
  }
  const num = Number(str);
  if (!Number.isInteger(num) || num < 1 || num > 100) {
    return { valid: false, error: 'Workers required must be between 1 and 100.' };
  }
  return { valid: true, value: num };
}

export function validateIndianPhone(raw: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const digits = raw.replace(/[\s\-()]/g, '').replace(/^\+91/, '');
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
    };
  }
  return { valid: true, normalized: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` };
}

export function validateImageFile(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string } {
  const normalizedType = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const validExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
  const validMime = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedType);

  if (!validMime || !validExt) {
    return {
      valid: false,
      error: 'Unsupported image format. Please choose a JPEG, JPG, PNG, or WebP file.',
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'The selected image file is empty.' };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      valid: false,
      error: 'Image exceeds the 5 MB size limit. Please select a smaller photograph.',
    };
  }
  return { valid: true };
}

export function parseSkillsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export function validateScheduleWindow(
  startIso: string | null | undefined,
  endIso: string | null | undefined
): { valid: boolean; error?: string } {
  if (!startIso && !endIso) {
    return { valid: true };
  }
  if ((startIso && !endIso) || (!startIso && endIso)) {
    return {
      valid: false,
      error: 'Please provide both start and end date/time for scheduled bookings.',
    };
  }
  const startMs = Date.parse(startIso!);
  const endMs = Date.parse(endIso!);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { valid: false, error: 'Invalid schedule date or time.' };
  }
  if (endMs <= startMs) {
    return { valid: false, error: 'End date/time must be after start date/time.' };
  }
  return { valid: true };
}

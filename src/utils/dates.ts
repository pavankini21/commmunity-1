const DATE_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function getTodayDateInputValue(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function extractDateInputValue(value: string | null | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (DATE_INPUT_RE.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
}

export function parseDateInputParts(dateStr: string): { year: number; month: number; day: number } | null {
  const match = DATE_INPUT_RE.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(year, month - 1, day);
  if (
    Number.isNaN(check.getTime()) ||
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function toMiddayIsoFromDateInput(dateStr: string): string | null {
  const parts = parseDateInputParts(dateStr);
  if (!parts) return null;
  return new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0, 0).toISOString();
}

export function formatReadableDate(
  value: string | null | undefined,
  fallback = 'Not specified'
): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  const dateParts = parseDateInputParts(trimmed);
  const dateObj = dateParts
    ? new Date(dateParts.year, dateParts.month - 1, dateParts.day)
    : new Date(trimmed);

  if (Number.isNaN(dateObj.getTime())) {
    return fallback;
  }

  return dateObj.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function validateWorkOrAvailabilityDate(
  rawDate: string,
  options: {
    label: string;
    required?: boolean;
    existingDate?: string | null;
    today?: string;
  }
): { valid: boolean; error?: string } {
  const trimmed = rawDate.trim();
  if (!trimmed) {
    if (options.required) {
      return { valid: false, error: `Please select a valid ${options.label.toLowerCase()}.` };
    }
    return { valid: true };
  }

  if (!parseDateInputParts(trimmed)) {
    return { valid: false, error: `Please select a valid ${options.label.toLowerCase()}.` };
  }

  const todayStr = options.today ?? getTodayDateInputValue();
  const existingStr = extractDateInputValue(options.existingDate);

  if (trimmed < todayStr && trimmed !== existingStr) {
    return {
      valid: false,
      error: `${options.label} cannot be in the past. Please choose today or a future date.`,
    };
  }

  return { valid: true };
}

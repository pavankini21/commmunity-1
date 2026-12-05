import type { PaymentUnit } from '../types/database';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatINR(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Payment amount must be a non-negative finite number.');
  }
  const rounded = Math.round(amount * 100) / 100;
  return `₹${inrFormatter.format(rounded)}`;
}

export function calculateEstimatedTotal(
  paymentAmountPerWorker: number,
  workersRequired: number
): number {
  if (!Number.isFinite(paymentAmountPerWorker) || paymentAmountPerWorker <= 0) {
    throw new Error('Payment amount per worker must be greater than zero.');
  }
  if (!Number.isInteger(workersRequired) || workersRequired < 1) {
    throw new Error('Workers required must be an integer of at least 1.');
  }
  return Math.round(paymentAmountPerWorker * workersRequired * 100) / 100;
}

export function getUnitSuffix(unit: PaymentUnit): string {
  switch (unit) {
    case 'per_hour':
      return 'per hour';
    case 'per_day':
      return 'per day';
    case 'per_month':
      return 'per month';
    case 'per_job':
      return 'for the complete job';
  }
}

export function getCompactUnitSuffix(unit: PaymentUnit): string {
  switch (unit) {
    case 'per_hour':
      return '/hour';
    case 'per_day':
      return '/day';
    case 'per_month':
      return '/month';
    case 'per_job':
      return 'for the complete job';
  }
}

export function formatPerWorkerRate(
  paymentAmountPerWorker: number,
  unit: PaymentUnit
): string {
  const formatted = formatINR(paymentAmountPerWorker);
  if (unit === 'per_job') {
    return `${formatted} per worker for the complete job`;
  }
  return `${formatted} per worker ${getUnitSuffix(unit)}`;
}

export function formatEstimatedTotal(
  paymentAmountPerWorker: number,
  workersRequired: number,
  unit: PaymentUnit
): string {
  const total = calculateEstimatedTotal(paymentAmountPerWorker, workersRequired);
  const formattedTotal = formatINR(total);
  return `Estimated total: ${formattedTotal} ${getUnitSuffix(unit)}`;
}

export function formatJobPostConfirmation(
  paymentAmountPerWorker: number,
  workersRequired: number,
  unit: PaymentUnit
): string {
  const rateText = formatPerWorkerRate(paymentAmountPerWorker, unit);
  const total = calculateEstimatedTotal(paymentAmountPerWorker, workersRequired);
  const formattedTotal = formatINR(total);
  const workerNoun = workersRequired === 1 ? 'worker' : 'workers';
  return `You are offering ${rateText} for ${workersRequired} ${workerNoun}. Estimated total: ${formattedTotal} ${getUnitSuffix(unit)}.`;
}

export function buildWorkerPaymentBreakdown(
  paymentAmountPerWorker: number,
  workersRequired: number,
  unit: PaymentUnit
): {
  perWorkerDisplay: string;
  estimatedTotal: number;
  estimatedTotalDisplay: string;
  workerLines: string[];
} {
  const estimatedTotal = calculateEstimatedTotal(paymentAmountPerWorker, workersRequired);
  const formatted = formatINR(paymentAmountPerWorker);
  const compactUnit =
    unit === 'per_job' ? ' per worker for the complete job' : `${getCompactUnitSuffix(unit)} per worker`;

  const previewCount = Math.min(workersRequired, 5);
  const workerLines: string[] = [];
  for (let i = 1; i <= previewCount; i += 1) {
    workerLines.push(`Worker ${i}: ${formatted}${compactUnit}`);
  }
  if (workersRequired > previewCount) {
    workerLines.push(
      `+ ${workersRequired - previewCount} more workers at ${formatted}${compactUnit}`
    );
  }

  return {
    perWorkerDisplay: formatPerWorkerRate(paymentAmountPerWorker, unit),
    estimatedTotal,
    estimatedTotalDisplay: formatEstimatedTotal(paymentAmountPerWorker, workersRequired, unit),
    workerLines,
  };
}

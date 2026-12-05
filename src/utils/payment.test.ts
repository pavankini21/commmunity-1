import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkerPaymentBreakdown,
  calculateEstimatedTotal,
  formatEstimatedTotal,
  formatINR,
  formatJobPostConfirmation,
  formatPerWorkerRate,
} from './payment';

test('formatINR formats Indian Rupees without dollar symbols', () => {
  assert.equal(formatINR(500), '₹500');
  assert.equal(formatINR(1500), '₹1,500');
  assert.equal(formatINR(125000.5), '₹1,25,000.5');
  assert.ok(!formatINR(1500).includes('$'));
  assert.ok(!formatINR(1500).includes('USD'));
});

test('calculateEstimatedTotal multiplies per-worker rate by workers_required accurately', () => {
  assert.equal(calculateEstimatedTotal(500, 3), 1500);
  assert.equal(calculateEstimatedTotal(333.33, 3), 999.99);
  assert.throws(() => calculateEstimatedTotal(-100, 2));
  assert.throws(() => calculateEstimatedTotal(0, 2));
  assert.throws(() => calculateEstimatedTotal(500, 0));
  assert.throws(() => calculateEstimatedTotal(500, 1.5));
});

test('formatPerWorkerRate always includes unit and "per worker"', () => {
  assert.equal(formatPerWorkerRate(500, 'per_hour'), '₹500 per worker per hour');
  assert.equal(formatPerWorkerRate(500, 'per_day'), '₹500 per worker per day');
  assert.equal(formatPerWorkerRate(15000, 'per_month'), '₹15,000 per worker per month');
  assert.equal(
    formatPerWorkerRate(2000, 'per_job'),
    '₹2,000 per worker for the complete job'
  );
});

test('formatJobPostConfirmation matches required ₹500/day for 3 workers text', () => {
  assert.equal(
    formatJobPostConfirmation(500, 3, 'per_day'),
    'You are offering ₹500 per worker per day for 3 workers. Estimated total: ₹1,500 per day.'
  );
  assert.equal(
    formatJobPostConfirmation(2000, 3, 'per_job'),
    'You are offering ₹2,000 per worker for the complete job for 3 workers. Estimated total: ₹6,000 for the complete job.'
  );
});

test('buildWorkerPaymentBreakdown lists per-worker lines and combined total', () => {
  const breakdown = buildWorkerPaymentBreakdown(500, 3, 'per_day');
  assert.equal(breakdown.estimatedTotal, 1500);
  assert.equal(breakdown.estimatedTotalDisplay, 'Estimated total: ₹1,500 per day');
  assert.deepEqual(breakdown.workerLines, [
    'Worker 1: ₹500/day per worker',
    'Worker 2: ₹500/day per worker',
    'Worker 3: ₹500/day per worker',
  ]);
  assert.equal(
    formatEstimatedTotal(12000, 2, 'per_month'),
    'Estimated total: ₹24,000 per month'
  );
});

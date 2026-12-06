import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDateInputValue,
  formatReadableDate,
  toMiddayIsoFromDateInput,
  validateWorkOrAvailabilityDate,
} from './dates';

test('extractDateInputValue preserves YYYY-MM-DD and converts ISO timestamps safely', () => {
  assert.equal(extractDateInputValue('2026-12-15'), '2026-12-15');
  assert.equal(extractDateInputValue(''), '');
  assert.equal(extractDateInputValue(null), '');

  const middayIso = toMiddayIsoFromDateInput('2026-12-15');
  assert.ok(middayIso);
  assert.equal(extractDateInputValue(middayIso), '2026-12-15');
});

test('formatReadableDate formats dates clearly without UTC off-by-one drift', () => {
  assert.equal(formatReadableDate('2026-12-15'), '15 Dec 2026');
  assert.equal(formatReadableDate(null, 'Flexible'), 'Flexible');
  assert.equal(formatReadableDate('invalid', 'Flexible'), 'Flexible');
});

test('validateWorkOrAvailabilityDate blocks past dates and invalid dates while allowing today/future', () => {
  const today = '2026-12-05';

  assert.equal(
    validateWorkOrAvailabilityDate('', {
      label: 'Work required date',
      required: true,
      today,
    }).valid,
    false
  );

  assert.equal(
    validateWorkOrAvailabilityDate('2026-02-30', {
      label: 'Work required date',
      required: true,
      today,
    }).valid,
    false
  );

  assert.equal(
    validateWorkOrAvailabilityDate('2026-12-04', {
      label: 'Work required date',
      required: true,
      today,
    }).valid,
    false
  );

  assert.equal(
    validateWorkOrAvailabilityDate('2026-12-05', {
      label: 'Work required date',
      required: true,
      today,
    }).valid,
    true
  );

  assert.equal(
    validateWorkOrAvailabilityDate('2026-12-20', {
      label: 'Availability date',
      required: true,
      today,
    }).valid,
    true
  );

  // Allows keeping an untouched historical date when editing unrelated fields
  assert.equal(
    validateWorkOrAvailabilityDate('2026-12-01', {
      label: 'Work required date',
      required: true,
      existingDate: '2026-12-01',
      today,
    }).valid,
    true
  );
});

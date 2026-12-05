import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMAGE_BYTES,
  parseSkillsInput,
  validateImageFile,
  validateIndianPhone,
  validatePaymentAmount,
  validateScheduleWindow,
  validateWorkersRequired,
} from './validation';

test('validatePaymentAmount rejects negative, zero, and malformed amounts', () => {
  assert.equal(validatePaymentAmount('500').value, 500);
  assert.equal(validatePaymentAmount('500.75').value, 500.75);
  assert.equal(validatePaymentAmount('-200').valid, false);
  assert.equal(validatePaymentAmount('0').valid, false);
  assert.equal(validatePaymentAmount('500.123').valid, false);
  assert.equal(validatePaymentAmount('₹500').valid, false);
});

test('validateWorkersRequired accepts integers 1..100', () => {
  assert.equal(validateWorkersRequired('3').value, 3);
  assert.equal(validateWorkersRequired('0').valid, false);
  assert.equal(validateWorkersRequired('1.5').valid, false);
});

test('validateIndianPhone normalizes 10-digit Indian numbers', () => {
  const res = validateIndianPhone('+91 98765 43210');
  assert.equal(res.valid, true);
  assert.equal(res.normalized, '+91 98765 43210');
  assert.equal(validateIndianPhone('12345').valid, false);
});

test('validateImageFile blocks unsupported formats and >5MB files', () => {
  assert.equal(
    validateImageFile({ name: 'photo.jpg', type: 'image/jpeg', size: 1024 * 500 }).valid,
    true
  );
  assert.equal(
    validateImageFile({ name: 'doc.pdf', type: 'application/pdf', size: 1024 }).valid,
    false
  );
  assert.equal(
    validateImageFile({
      name: 'huge.png',
      type: 'image/png',
      size: MAX_IMAGE_BYTES + 1,
    }).valid,
    false
  );
});

test('parseSkillsInput trims and deduplicates skills', () => {
  assert.deepEqual(parseSkillsInput(' Wiring, MCB Panel, wiring , Soldering '), [
    'Wiring',
    'MCB Panel',
    'Soldering',
  ]);
});

test('validateScheduleWindow rejects end before start', () => {
  assert.equal(
    validateScheduleWindow('2026-12-10T12:00:00Z', '2026-12-10T10:00:00Z').valid,
    false
  );
  assert.equal(
    validateScheduleWindow('2026-12-10T09:00:00Z', '2026-12-10T13:00:00Z').valid,
    true
  );
});

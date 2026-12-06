import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMAGE_BYTES,
  parseSkillsInput,
  sanitizePostgrestSearchTerm,
  validateImageFile,
  validateIndianPhone,
  validateScheduleWindow,
  validateWorkersRequired,
} from './validation';

test('validateWorkersRequired accepts integers 1..100', () => {
  assert.equal(validateWorkersRequired('3').value, 3);
  assert.equal(validateWorkersRequired('0').valid, false);
  assert.equal(validateWorkersRequired('101').valid, false);
  assert.equal(validateWorkersRequired('1.5').valid, false);
});

test('validateIndianPhone normalizes 10-digit Indian numbers and accepts valid international E.164', () => {
  const res = validateIndianPhone('+91 98765 43210');
  assert.equal(res.valid, true);
  assert.equal(res.normalized, '+91 98765 43210');

  const intl = validateIndianPhone('+1 415 555 2671');
  assert.equal(intl.valid, true);
  assert.equal(intl.normalized, '+14155552671');

  assert.equal(validateIndianPhone('12345').valid, false);
  assert.equal(validateIndianPhone('1234567890').valid, false);
});

test('validateImageFile blocks unsupported formats, empty, and >5MB files', () => {
  assert.equal(
    validateImageFile({ name: 'photo.jpg', type: 'image/jpeg', size: 1024 * 500 }).valid,
    true
  );
  assert.equal(
    validateImageFile({ name: 'empty.png', type: 'image/png', size: 0 }).valid,
    false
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

test('validateScheduleWindow rejects end before start and half-filled windows', () => {
  assert.equal(
    validateScheduleWindow('2026-12-10T12:00:00Z', '2026-12-10T10:00:00Z').valid,
    false
  );
  assert.equal(validateScheduleWindow('2026-12-10T12:00:00Z', null).valid, false);
  assert.equal(
    validateScheduleWindow('2026-12-10T09:00:00Z', '2026-12-10T13:00:00Z').valid,
    true
  );
});

test('sanitizePostgrestSearchTerm strips commas and parentheses safely', () => {
  assert.equal(sanitizePostgrestSearchTerm('Kadri, Mangaluru'), 'Kadri Mangaluru');
  assert.equal(sanitizePostgrestSearchTerm('Wiring (3-phase), MCB)'), 'Wiring 3-phase MCB');
  assert.equal(sanitizePostgrestSearchTerm(',,,()  '), '');
});

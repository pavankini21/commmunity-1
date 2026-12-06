import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSupabaseError, isSchemaSetupError } from './errors';

test('formatSupabaseError identifies un-migrated view, table, function, and sequence grant 42501 errors as schema setup issues', () => {
  const viewErr = { code: '42501', message: 'permission denied for view public_profiles' };
  const tableErr = { code: '42501', message: 'permission denied for table profiles' };
  const fnErr = { code: '42501', message: 'permission denied for function create_work_request' };
  const seqErr = { code: '42501', message: 'permission denied for sequence requests_id_seq' };
  const missingTable = { code: 'PGRST205', message: "Could not find the table 'public.worker_listings' in the schema cache" };

  assert.match(formatSupabaseError(viewErr), /001_localjob_schema\.sql/);
  assert.match(formatSupabaseError(tableErr), /001_localjob_schema\.sql/);
  assert.match(formatSupabaseError(fnErr), /001_localjob_schema\.sql/);
  assert.match(formatSupabaseError(seqErr), /001_localjob_schema\.sql/);
  assert.match(formatSupabaseError(missingTable), /001_localjob_schema\.sql/);
  assert.equal(isSchemaSetupError(viewErr), true);
  assert.equal(isSchemaSetupError(tableErr), true);
  assert.equal(isSchemaSetupError(fnErr), true);
  assert.equal(isSchemaSetupError(seqErr), true);
  assert.equal(isSchemaSetupError(missingTable), true);
});

test('formatSupabaseError preserves exact detail on genuine RLS violations and explains FORBIDDEN reasons', () => {
  const rlsErr = { code: '42501', message: 'new row violates row-level security policy for table "work_posts"' };
  assert.equal(
    formatSupabaseError(rlsErr),
    'Permission denied. You are not authorized to perform this action. (new row violates row-level security policy for table "work_posts")'
  );
  assert.equal(isSchemaSetupError(rlsErr), false);

  const forbiddenErr = { code: 'P0001', message: 'FORBIDDEN: Only the hirer can confirm completed work.' };
  assert.equal(formatSupabaseError(forbiddenErr), 'Only the hirer can confirm completed work.');

  const storageErr = { code: '42501', message: 'new row violates row-level security policy for table "storage.objects"' };
  assert.match(formatSupabaseError(storageErr), /localjob-images/);
});

test('formatSupabaseError identifies legacy work_posts_status_check violations as incomplete schema migration', () => {
  const checkErr = {
    code: '23514',
    message: 'new row for relation "work_posts" violates check constraint "work_posts_status_check"',
  };
  assert.match(formatSupabaseError(checkErr), /001_localjob_schema\.sql/);
  assert.equal(isSchemaSetupError(checkErr), true);
});

test('formatSupabaseError formats DUPLICATE_REQUEST cleanly', () => {
  const dupErr = {
    code: 'P0001',
    message: 'DUPLICATE_REQUEST: You already have an active request for this work post.',
  };
  assert.equal(
    formatSupabaseError(dupErr),
    'You already have an active request for this listing.'
  );
  assert.equal(isSchemaSetupError(dupErr), false);
});


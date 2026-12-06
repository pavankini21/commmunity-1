import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSupabaseError, isSchemaSetupError } from './errors';

test('formatSupabaseError identifies un-migrated view and table grant 42501 errors as schema setup issues', () => {
  const viewErr = { code: '42501', message: 'permission denied for view public_profiles' };
  const tableErr = { code: '42501', message: 'permission denied for table profiles' };
  const missingTable = { code: 'PGRST205', message: "Could not find the table 'public.worker_listings' in the schema cache" };

  assert.match(formatSupabaseError(viewErr), /001_localjob_schema\.sql/);
  assert.match(formatSupabaseError(tableErr), /001_localjob_schema\.sql/);
  assert.match(formatSupabaseError(missingTable), /001_localjob_schema\.sql/);
  assert.equal(isSchemaSetupError(viewErr), true);
  assert.equal(isSchemaSetupError(tableErr), true);
  assert.equal(isSchemaSetupError(missingTable), true);
});

test('formatSupabaseError preserves permission denied for genuine RLS violations', () => {
  const rlsErr = { code: '42501', message: 'new row violates row-level security policy for table "work_posts"' };
  assert.equal(
    formatSupabaseError(rlsErr),
    'Permission denied. You are not authorized to perform this action.'
  );
  assert.equal(isSchemaSetupError(rlsErr), false);
});

test('formatSupabaseError identifies legacy work_posts_status_check violations as incomplete schema migration', () => {
  const checkErr = {
    code: '23514',
    message: 'new row for relation "work_posts" violates check constraint "work_posts_status_check"',
  };
  assert.match(formatSupabaseError(checkErr), /001_localjob_schema\.sql/);
  assert.equal(isSchemaSetupError(checkErr), true);
});

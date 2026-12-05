import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATIONS, type TranslationKey } from './translations';

test('all English translation keys exist and are non-empty in Kannada and Hindi', () => {
  const enKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
  for (const key of enKeys) {
    assert.ok(TRANSLATIONS.kn[key]?.trim().length > 0, `Missing Kannada key: ${key}`);
    assert.ok(TRANSLATIONS.hi[key]?.trim().length > 0, `Missing Hindi key: ${key}`);
  }
});

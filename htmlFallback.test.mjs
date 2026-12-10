// run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createBlankConfig } from './model.js';
import { validateConfig } from './validator.js';
import { setServerAccounts } from './serverAccounts.js';
import { collectHtmlFallbackWarnings, isHtmlFallbackOn, needsBackendUrl, setHtmlFallback } from './htmlFallback.js';

test('a new config has the fallback off and needs no backend', () => {
  const config = createBlankConfig();
  assert.equal(isHtmlFallbackOn(config), false);
  assert.equal(needsBackendUrl(config), false);
});

test('only an explicit true counts as on', () => {
  assert.equal(isHtmlFallbackOn({ general: { accessibility: { generateHtmlFallback: true } } }), true);
  assert.equal(isHtmlFallbackOn({ general: { accessibility: { generateHtmlFallback: 'true' } } }), false);
  assert.equal(isHtmlFallbackOn({ general: {} }), false);
  assert.equal(isHtmlFallbackOn(undefined), false);
});

test('turning it on writes the flag and an empty URL to fill in', () => {
  const general = {};
  setHtmlFallback(general, true);
  assert.deepEqual(general, { accessibility: { generateHtmlFallback: true }, backend_url: '' });
});

test('turning it on keeps a URL that is already there; turning it off keeps it too', () => {
  const general = { backend_url: 'https://diary.example.org' };
  setHtmlFallback(general, true);
  setHtmlFallback(general, false);
  assert.equal(general.backend_url, 'https://diary.example.org');
  assert.equal(general.accessibility.generateHtmlFallback, false);
});

test('the Backend URL box is needed by the fallback or by server accounts', () => {
  const fallback = createBlankConfig();
  setHtmlFallback(fallback.general, true);
  const accounts = createBlankConfig();
  setServerAccounts(accounts.general, true);
  assert.equal(needsBackendUrl(fallback), true);
  assert.equal(needsBackendUrl(accounts), true);
});

test('a localhost backend is warned about, with the fallback on', () => {
  const config = createBlankConfig();
  setHtmlFallback(config.general, true);
  config.general.backend_url = 'http://localhost:5055';
  assert.equal(collectHtmlFallbackWarnings(config).length, 1);
  config.general.backend_url = 'https://diary.example.org';
  assert.deepEqual(collectHtmlFallbackWarnings(config), []);
});

test('no warning with the fallback off', () => {
  const config = createBlankConfig();
  config.general.backend_url = 'http://localhost:5055';
  assert.deepEqual(collectHtmlFallbackWarnings(config), []);
});

// ELiDDI's own schema decides what is an error. Skipped unless it sits next door.
const REAL_SCHEMA = new URL('../ELiDDI/config/config.schema.json', import.meta.url);
test('the real schema rejects the fallback without a backend_url, and accepts it with one', { skip: !existsSync(REAL_SCHEMA) }, () => {
  const schema = JSON.parse(readFileSync(REAL_SCHEMA, 'utf8'));
  const pathsOf = (config) =>
    validateConfig(schema, config)
      .filter((e) => e.path.startsWith('/general'))
      .map((e) => e.path);
  const config = createBlankConfig();
  setHtmlFallback(config.general, true);
  assert.ok(pathsOf(config).some((p) => p.includes('backend_url')), 'blank backend_url is an error');
  config.general.backend_url = 'https://diary.example.org';
  assert.deepEqual(pathsOf(config).filter((p) => p.includes('backend_url')), []);
});

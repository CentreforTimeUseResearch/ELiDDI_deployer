// run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createBlankConfig } from './model.js';
import { validateConfig } from './validator.js';
import { setServerAccounts } from './serverAccounts.js';
import { collectQuestionnaireWarnings, getQuestionnaireUrl, setQuestionnaireUrl } from './questionnaire.js';

const URL_ = 'https://org.github.io/ELiDDI_questionnaire/';
const withAccounts = () => {
  const config = createBlankConfig();
  setServerAccounts(config.general, true);
  config.general.backend_url = 'https://diary.example.org';
  return config;
};

test('a new config has no questionnaire', () => {
  const config = createBlankConfig();
  assert.equal(getQuestionnaireUrl(config), '');
  assert.equal('questionnaire' in config.general, false);
});

test('a value is written as given, as { url }', () => {
  const general = {};
  setQuestionnaireUrl(general, URL_);
  assert.deepEqual(general, { questionnaire: { url: URL_ } });
});

test('surrounding spaces are dropped, nothing else is changed', () => {
  const general = {};
  setQuestionnaireUrl(general, `  ${URL_}  `);
  assert.equal(general.questionnaire.url, URL_);
  setQuestionnaireUrl(general, 'https://x.org/a/b/');
  assert.equal(general.questionnaire.url, 'https://x.org/a/b/');
});

test('an empty field removes the setting, so the config is as before', () => {
  const general = { questionnaire: { url: URL_ }, backend_url: 'https://a.example' };
  setQuestionnaireUrl(general, '');
  assert.deepEqual(general, { backend_url: 'https://a.example' });
  setQuestionnaireUrl(general, '   ');
  assert.equal('questionnaire' in general, false);
  setQuestionnaireUrl(general, undefined);
  assert.equal('questionnaire' in general, false);
});

test('the setting survives a JSON round trip', () => {
  const config = withAccounts();
  setQuestionnaireUrl(config.general, URL_);
  assert.equal(getQuestionnaireUrl(JSON.parse(JSON.stringify(config))), URL_);
});

test('no warnings without a questionnaire, whatever else is set', () => {
  assert.deepEqual(collectQuestionnaireWarnings(createBlankConfig()), []);
  assert.deepEqual(collectQuestionnaireWarnings(withAccounts()), []);
});

test('no warnings for a questionnaire with accounts, a backend and an https address', () => {
  const config = withAccounts();
  setQuestionnaireUrl(config.general, URL_);
  assert.deepEqual(collectQuestionnaireWarnings(config), []);
});

test('warns when server accounts are off or missing', () => {
  const config = createBlankConfig();
  config.general.backend_url = 'https://diary.example.org';
  setQuestionnaireUrl(config.general, URL_);
  assert.deepEqual(
    collectQuestionnaireWarnings(config).map((w) => w.path),
    ['/general/server_accounts']
  );
  config.general.server_accounts = false;
  assert.deepEqual(
    collectQuestionnaireWarnings(config).map((w) => w.path),
    ['/general/server_accounts']
  );
});

test('warns when the backend URL is missing or empty', () => {
  const config = withAccounts();
  config.general.backend_url = '';
  setQuestionnaireUrl(config.general, URL_);
  assert.deepEqual(
    collectQuestionnaireWarnings(config).map((w) => w.path),
    ['/general/backend_url']
  );
  delete config.general.backend_url;
  assert.equal(collectQuestionnaireWarnings(config).length, 1);
});

test('warns about both at once', () => {
  const config = createBlankConfig();
  setQuestionnaireUrl(config.general, URL_);
  assert.deepEqual(
    collectQuestionnaireWarnings(config).map((w) => w.path),
    ['/general/server_accounts', '/general/backend_url']
  );
});

test('warns about an http address, and about one that points at this computer', () => {
  const config = withAccounts();
  setQuestionnaireUrl(config.general, 'http://questionnaire.example.org/');
  assert.equal(collectQuestionnaireWarnings(config).length, 1);
  setQuestionnaireUrl(config.general, 'http://localhost:8080/');
  assert.equal(collectQuestionnaireWarnings(config).length, 2);
  setQuestionnaireUrl(config.general, 'https://127.0.0.1/');
  assert.equal(collectQuestionnaireWarnings(config).length, 1);
});

// ELiDDI's own schema decides what is an error. Skipped unless it sits next door.
const REAL_SCHEMA = new URL('../ELiDDI/config/config.schema.json', import.meta.url);
const schemaErrors = (config) => {
  const schema = JSON.parse(readFileSync(REAL_SCHEMA, 'utf8'));
  return validateConfig(schema, config).filter((e) => e.path.startsWith('/general'));
};

test(
  'the real schema accepts a questionnaire with accounts and a backend, and writes nothing when empty',
  { skip: !existsSync(REAL_SCHEMA) },
  () => {
    const config = withAccounts();
    setQuestionnaireUrl(config.general, URL_);
    assert.deepEqual(schemaErrors(config), []);
    setQuestionnaireUrl(config.general, '');
    assert.deepEqual(schemaErrors(config), []);
  }
);

test('the real schema rejects a questionnaire without accounts or a backend', { skip: !existsSync(REAL_SCHEMA) }, () => {
  const config = createBlankConfig();
  setQuestionnaireUrl(config.general, URL_);
  const paths = schemaErrors(config).map((e) => e.path);
  assert.ok(paths.some((p) => p.includes('server_accounts') || p.includes('backend_url')), paths.join(', '));
  // the warnings name the same two things
  assert.equal(collectQuestionnaireWarnings(config).length, 2);
});

test('the real schema rejects an address that is not http(s)', { skip: !existsSync(REAL_SCHEMA) }, () => {
  const config = withAccounts();
  setQuestionnaireUrl(config.general, 'ftp://x.org/');
  assert.ok(schemaErrors(config).some((e) => e.path.includes('questionnaire')));
});

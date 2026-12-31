// run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createBlankConfig } from './model.js';
import { validateConfig } from './validator.js';
import { setDayRestrictionMode } from './dayRestriction.js';
import { setServerAccounts } from './serverAccounts.js';
import { setQuestionnaireUrl } from './questionnaire.js';
import {
  DEFAULT_DIARY_DAYS,
  collectDiaryDaysWarnings,
  getDiaryDays,
  getRedirectAfterDay,
  redirectAfterDayOptions,
  setDiaryDays,
  setRedirectAfterDay,
} from './diaryDays.js';

const withQuestionnaire = () => {
  const config = createBlankConfig();
  setServerAccounts(config.general, true);
  config.general.backend_url = 'https://diary.example.org';
  setQuestionnaireUrl(config.general, 'https://q.example.org/');
  return config;
};

test('a new config has neither setting, and the field reads the default', () => {
  const config = createBlankConfig();
  assert.equal('diary_days' in config.general, false);
  assert.equal('redirect_after_day' in config.general, false);
  assert.equal(getDiaryDays(config), 2);
  assert.equal(getRedirectAfterDay(config), '');
});

test('a number of days is written as given', () => {
  const general = {};
  setDiaryDays(general, 5);
  assert.deepEqual(general, { diary_days: 5 });
  assert.equal(getDiaryDays({ general }), 5);
});

test('the default, or an empty field, removes the setting so the config is as before', () => {
  const general = { diary_days: 5, backend_url: 'https://a.example' };
  setDiaryDays(general, DEFAULT_DIARY_DAYS);
  assert.deepEqual(general, { backend_url: 'https://a.example' });
  setDiaryDays(general, 4);
  setDiaryDays(general, undefined);
  assert.equal('diary_days' in general, false);
  setDiaryDays(general, 3);
  setDiaryDays(general, NaN);
  assert.equal('diary_days' in general, false);
});

test('a number the schema will refuse is written as typed, not changed', () => {
  const general = {};
  setDiaryDays(general, 0);
  assert.equal(general.diary_days, 0);
  setDiaryDays(general, 2.5);
  assert.equal(general.diary_days, 2.5);
  // and the field falls back to what ELiDDI will use
  assert.equal(getDiaryDays({ general }), 2);
});

test('a destination is written, and removed again by the "as before" choice', () => {
  const general = {};
  setRedirectAfterDay(general, 'thank_you_page');
  assert.deepEqual(general, { redirect_after_day: 'thank_you_page' });
  setRedirectAfterDay(general, 'url');
  assert.equal(getRedirectAfterDay({ general }), 'url');
  setRedirectAfterDay(general, '');
  assert.deepEqual(general, {});
});

test('an unknown destination is refused', () => {
  assert.throws(() => setRedirectAfterDay({}, 'somewhere'), /Unknown redirect/);
});

test('both settings survive a JSON round trip', () => {
  const config = createBlankConfig();
  setDiaryDays(config.general, 5);
  setRedirectAfterDay(config.general, 'thank_you_page');
  const again = JSON.parse(JSON.stringify(config));
  assert.equal(getDiaryDays(again), 5);
  assert.equal(getRedirectAfterDay(again), 'thank_you_page');
});

test('the questionnaire is offered only for a study that has one', () => {
  const values = (config) => redirectAfterDayOptions(config).map((o) => o.value);
  assert.deepEqual(values(createBlankConfig()), ['', 'thank_you_page', 'url']);
  assert.deepEqual(values(withQuestionnaire()), ['', 'thank_you_page', 'url', 'questionnaire']);
  const noAccounts = withQuestionnaire();
  setServerAccounts(noAccounts.general, false);
  assert.equal(values(noAccounts).includes('questionnaire'), false);
});

test('a chosen questionnaire stays in the list even when the study lost it', () => {
  const config = createBlankConfig();
  setRedirectAfterDay(config.general, 'questionnaire');
  assert.ok(redirectAfterDayOptions(config).some((o) => o.value === 'questionnaire'));
});

test('every option has words for the researcher', () => {
  for (const option of redirectAfterDayOptions(withQuestionnaire())) {
    assert.ok(option.label.length > 10, option.value);
  }
});

test('no warnings with neither setting, or with a sensible pair', () => {
  assert.deepEqual(collectDiaryDaysWarnings(createBlankConfig()), []);
  const config = createBlankConfig();
  setDiaryDays(config.general, 5);
  setRedirectAfterDay(config.general, 'thank_you_page');
  config.general.primary_redirect_url = '';
  assert.deepEqual(collectDiaryDaysWarnings(config), []);
});

test('days other than 2 warn with a fixed or weekday and weekend restriction', () => {
  for (const mode of ['fixed', 'weekday_weekend']) {
    const config = createBlankConfig();
    setDayRestrictionMode(config.general, mode);
    setDiaryDays(config.general, 5);
    const warnings = collectDiaryDaysWarnings(config);
    assert.equal(warnings.length, 1, mode);
    assert.equal(warnings[0].path, '/general/diary_days');
  }
  const any = createBlankConfig();
  setDiaryDays(any.general, 5);
  assert.deepEqual(collectDiaryDaysWarnings(any), []);
});

test('the Primary redirect URL being empty warns only for the destination that uses it', () => {
  const config = createBlankConfig();
  config.general.primary_redirect_url = '  ';
  setRedirectAfterDay(config.general, 'url');
  assert.equal(collectDiaryDaysWarnings(config).length, 1);
  setRedirectAfterDay(config.general, 'thank_you_page');
  assert.deepEqual(collectDiaryDaysWarnings(config), []);
  setRedirectAfterDay(config.general, '');
  assert.deepEqual(collectDiaryDaysWarnings(config), []);
});

test('choosing the questionnaire without one warns', () => {
  const config = createBlankConfig();
  setRedirectAfterDay(config.general, 'questionnaire');
  const warnings = collectDiaryDaysWarnings(config);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].path, '/general/redirect_after_day');
  const ready = withQuestionnaire();
  setRedirectAfterDay(ready.general, 'questionnaire');
  assert.deepEqual(collectDiaryDaysWarnings(ready), []);
});

test('the thank-you page says the Primary redirect URL is not used', () => {
  const config = createBlankConfig();
  config.general.primary_redirect_url = 'https://survey.example.org/';
  setRedirectAfterDay(config.general, 'thank_you_page');
  const warnings = collectDiaryDaysWarnings(config);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].path, '/general/primary_redirect_url');
});

// ELiDDI's own schema decides what is an error. Skipped unless it sits next door.
const REAL_SCHEMA = new URL('../ELiDDI/config/config.schema.json', import.meta.url);
const schemaErrors = (config) => {
  const schema = JSON.parse(readFileSync(REAL_SCHEMA, 'utf8'));
  return validateConfig(schema, config).filter((e) => e.path.startsWith('/general'));
};
const real = { skip: !existsSync(REAL_SCHEMA) };

test('the real schema accepts what the fields write', real, () => {
  const config = createBlankConfig();
  assert.deepEqual(schemaErrors(config), []);
  setDiaryDays(config.general, 5);
  setRedirectAfterDay(config.general, 'thank_you_page');
  assert.deepEqual(schemaErrors(config), []);
  setRedirectAfterDay(config.general, 'url');
  config.general.primary_redirect_url = 'https://survey.example.org/';
  assert.deepEqual(schemaErrors(config), []);
  const q = withQuestionnaire();
  setRedirectAfterDay(q.general, 'questionnaire');
  assert.deepEqual(schemaErrors(q), []);
});

test('the real schema refuses what the warnings name', real, () => {
  const days = createBlankConfig();
  setDayRestrictionMode(days.general, 'weekday_weekend');
  setDiaryDays(days.general, 5);
  assert.ok(schemaErrors(days).some((e) => e.path.includes('diary_days')), 'diary_days with a restriction');
  assert.equal(collectDiaryDaysWarnings(days).length, 1);

  const questionnaire = createBlankConfig();
  setRedirectAfterDay(questionnaire.general, 'questionnaire');
  assert.ok(schemaErrors(questionnaire).length > 0, 'questionnaire without one');
  assert.equal(collectDiaryDaysWarnings(questionnaire).length, 1);

  const url = createBlankConfig();
  setRedirectAfterDay(url.general, 'url');
  assert.ok(schemaErrors(url).some((e) => e.path.includes('primary_redirect_url')), 'url with an empty address');
  assert.equal(collectDiaryDaysWarnings(url).length, 1);

  const zero = createBlankConfig();
  setDiaryDays(zero.general, 0);
  assert.ok(schemaErrors(zero).some((e) => e.path.includes('diary_days')), 'zero days');
});

// run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createBlankConfig } from './model.js';
import { validateConfig } from './validator.js';
import {
  collectDayRestrictionProblems,
  collectDayRestrictionWarnings,
  getDayRestrictionMode,
  isDayRestrictionError,
  isRealDate,
  setCutoffDate,
  setDayRestrictionMode,
  setFixedDay,
  setWindowHours,
} from './dayRestriction.js';

// The part of ELiDDI's config.schema.json that governs day_restriction, copied
// here so the test needs nothing else. A second test below checks it against the
// real schema when the ELiDDI repo sits next to this one.
const schema = {
  type: 'object',
  properties: { general: { type: 'object', properties: { day_restriction: { $ref: '#/definitions/dayRestriction' } } } },
  definitions: {
    dateKey: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$' },
    dayRestriction: {
      type: 'object',
      required: ['mode'],
      additionalProperties: false,
      properties: {
        mode: { enum: ['any', 'fixed', 'weekday_weekend'] },
        fixed_days: {
          type: 'array',
          items: { $ref: '#/definitions/dateKey' },
          minItems: 2,
          maxItems: 2,
          uniqueItems: true,
        },
        window_hours: { type: 'integer', minimum: 24, multipleOf: 24 },
        cutoff_date: { $ref: '#/definitions/dateKey' },
      },
      allOf: [
        {
          if: { properties: { mode: { const: 'fixed' } }, required: ['mode'] },
          then: {
            required: ['fixed_days'],
            not: { anyOf: [{ required: ['window_hours'] }, { required: ['cutoff_date'] }] },
          },
        },
        {
          if: { properties: { mode: { const: 'weekday_weekend' } }, required: ['mode'] },
          then: { not: { required: ['fixed_days'] } },
        },
        {
          if: { properties: { mode: { const: 'any' } }, required: ['mode'] },
          then: {
            not: {
              anyOf: [{ required: ['fixed_days'] }, { required: ['window_hours'] }, { required: ['cutoff_date'] }],
            },
          },
        },
      ],
    },
  },
};
const errorsOf = (config) => validateConfig(schema, config);
const fresh = () => createBlankConfig();

const BAD = [
  { mode: 'fixed' },
  { mode: 'fixed', fixed_days: ['2026-12-09'] },
  { mode: 'fixed', fixed_days: ['2026-12-09', '2026-12-10', '2026-12-11'] },
  { mode: 'fixed', fixed_days: ['2026-12-09', '2026-12-09'] },
  { mode: 'fixed', fixed_days: ['2026-12-09', '2026-12-10'], window_hours: 48 },
  { mode: 'fixed', fixed_days: ['2026-12-09', '2026-12-10'], cutoff_date: '2026-12-31' },
  { mode: 'weekday_weekend', fixed_days: ['2026-12-09', '2026-12-10'] },
  { mode: 'weekday_weekend', window_hours: 36 },
  { mode: 'weekday_weekend', window_hours: 0 },
  { mode: 'weekday_weekend', window_hours: 48.5 },
  { mode: 'weekday_weekend', cutoff_date: '31/12/2026' },
  { mode: 'weekday_weekend', surprise: true },
  { mode: 'any', window_hours: 48 },
  { mode: 'any', fixed_days: ['2026-12-09', '2026-12-10'] },
  { mode: 'sometimes' },
  {},
];

const GOOD = [
  { mode: 'any' },
  { mode: 'weekday_weekend' },
  { mode: 'weekday_weekend', window_hours: 24 },
  { mode: 'weekday_weekend', window_hours: 72, cutoff_date: '2026-12-31' },
  { mode: 'fixed', fixed_days: ['2026-12-13', '2026-12-09'] },
];

test('a new config has no day restriction, and is mode any', () => {
  const config = fresh();
  assert.equal('day_restriction' in config.general, false);
  assert.equal(getDayRestrictionMode(config), 'any');
  assert.deepEqual(errorsOf(config), []);
});

test('mode any writes no block at all, and removes one that was there', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'fixed');
  setDayRestrictionMode(config.general, 'any');
  assert.equal('day_restriction' in config.general, false);
  assert.deepEqual(errorsOf(config), []);
});

test('weekday_weekend with nothing else passes the schema', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'weekday_weekend');
  assert.deepEqual(config.general.day_restriction, { mode: 'weekday_weekend' });
  assert.deepEqual(errorsOf(config), []);
});

test('weekday_weekend with a window and a cut-off passes the schema', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'weekday_weekend');
  setWindowHours(config.general, 72);
  setCutoffDate(config.general, '2026-12-31');
  assert.deepEqual(config.general.day_restriction, {
    mode: 'weekday_weekend',
    window_hours: 72,
    cutoff_date: '2026-12-31',
  });
  assert.deepEqual(errorsOf(config), []);
});

test('clearing the window or the cut-off removes the field', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'weekday_weekend');
  setWindowHours(config.general, 72);
  setCutoffDate(config.general, '2026-12-31');
  setWindowHours(config.general, undefined);
  setCutoffDate(config.general, '');
  assert.deepEqual(config.general.day_restriction, { mode: 'weekday_weekend' });
});

test('fixed starts with two blank dates, which the schema rejects until they are filled in', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'fixed');
  assert.deepEqual(config.general.day_restriction.fixed_days, ['', '']);
  const errors = errorsOf(config);
  assert.ok(errors.length > 0);
  assert.ok(errors.every(isDayRestrictionError));
});

test('fixed with two distinct dates, in any order, passes the schema', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'fixed');
  setFixedDay(config.general, 0, '2026-12-13');
  setFixedDay(config.general, 1, '2026-12-09');
  assert.deepEqual(config.general.day_restriction, { mode: 'fixed', fixed_days: ['2026-12-13', '2026-12-09'] });
  assert.deepEqual(errorsOf(config), []);
});

test('fixed with the same date twice is an error', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'fixed');
  setFixedDay(config.general, 0, '2026-12-09');
  setFixedDay(config.general, 1, '2026-12-09');
  assert.deepEqual(errorsOf(config), [
    { path: '/general/day_restriction/fixed_days', message: 'must not repeat an item' },
  ]);
});

test('switching mode drops what belongs to the old mode, so the schema accepts the result', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'weekday_weekend');
  setWindowHours(config.general, 72);
  setCutoffDate(config.general, '2026-12-31');
  setDayRestrictionMode(config.general, 'fixed');
  assert.deepEqual(config.general.day_restriction, { mode: 'fixed', fixed_days: ['', ''] });
  setFixedDay(config.general, 0, '2026-12-09');
  setFixedDay(config.general, 1, '2026-12-13');
  assert.deepEqual(errorsOf(config), []);
  setDayRestrictionMode(config.general, 'weekday_weekend');
  assert.deepEqual(config.general.day_restriction, { mode: 'weekday_weekend' });
  assert.deepEqual(errorsOf(config), []);
});

test('choosing fixed again keeps the dates already typed', () => {
  const general = { day_restriction: { mode: 'fixed', fixed_days: ['2026-12-09', '2026-12-13'] } };
  setDayRestrictionMode(general, 'fixed');
  assert.deepEqual(general.day_restriction.fixed_days, ['2026-12-09', '2026-12-13']);
});

test('an unknown mode throws', () => {
  assert.throws(() => setDayRestrictionMode({}, 'sometimes'), /Unknown day restriction mode/);
});

test('setters refuse the wrong mode and a bad index', () => {
  const general = {};
  assert.throws(() => setFixedDay(general, 0, '2026-12-09'), /only apply to mode fixed/);
  assert.throws(() => setWindowHours(general, 48), /weekday_weekend/);
  assert.throws(() => setCutoffDate(general, '2026-12-31'), /weekday_weekend/);
  setDayRestrictionMode(general, 'fixed');
  assert.throws(() => setFixedDay(general, 2, '2026-12-09'), /index/);
});

test('every invalid combination is an error under the day restriction', () => {
  for (const restriction of BAD) {
    const errors = errorsOf({ general: { day_restriction: restriction } });
    assert.ok(errors.length > 0, JSON.stringify(restriction));
    assert.ok(errors.every(isDayRestrictionError), JSON.stringify(restriction));
  }
});

test('every valid combination passes', () => {
  for (const restriction of GOOD) {
    assert.deepEqual(errorsOf({ general: { day_restriction: restriction } }), [], JSON.stringify(restriction));
  }
});

// Guards against the copy above drifting from ELiDDI's real schema.
const REAL_SCHEMA = new URL('../ELiDDI/config/config.schema.json', import.meta.url);
test('the same verdicts from the real ELiDDI schema, when it is next door', { skip: !existsSync(REAL_SCHEMA) }, () => {
  const real = JSON.parse(readFileSync(REAL_SCHEMA, 'utf8'));
  const realErrors = (restriction) => {
    const config = fresh();
    config.general.day_restriction = restriction;
    return validateConfig(real, config).filter(isDayRestrictionError);
  };
  for (const restriction of BAD) {
    assert.ok(realErrors(restriction).length > 0, JSON.stringify(restriction));
  }
  for (const restriction of GOOD) {
    assert.deepEqual(realErrors(restriction), [], JSON.stringify(restriction));
  }
});

test('isRealDate catches what the pattern lets through', () => {
  assert.equal(isRealDate('2026-12-09'), true);
  assert.equal(isRealDate('2028-02-29'), true);
  assert.equal(isRealDate('2026-02-29'), false);
  assert.equal(isRealDate('2026-02-31'), false);
  assert.equal(isRealDate('2026-04-31'), false);
  assert.equal(isRealDate('09/12/2026'), false);
  assert.equal(isRealDate(undefined), false);
});

test('a date that is not a real day is a problem, however well-formed', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'fixed');
  setFixedDay(config.general, 0, '2026-02-31');
  setFixedDay(config.general, 1, '2026-12-09');
  assert.deepEqual(collectDayRestrictionProblems(config), [
    { path: '/general/day_restriction/fixed_days/0', message: '2026-02-31 is not a real date' },
  ]);
  setDayRestrictionMode(config.general, 'weekday_weekend');
  setCutoffDate(config.general, '2026-04-31');
  assert.equal(collectDayRestrictionProblems(config)[0].path, '/general/day_restriction/cutoff_date');
});

test('no problems without a restriction, or with real dates', () => {
  assert.deepEqual(collectDayRestrictionProblems(fresh()), []);
  const config = fresh();
  setDayRestrictionMode(config.general, 'fixed');
  setFixedDay(config.general, 0, '2026-12-09');
  setFixedDay(config.general, 1, '2026-12-13');
  assert.deepEqual(collectDayRestrictionProblems(config), []);
});

test('isDayRestrictionError tells the day restriction apart from other errors', () => {
  assert.equal(isDayRestrictionError({ path: '/general/day_restriction/fixed_days' }), true);
  assert.equal(isDayRestrictionError({ path: '/general/day_restriction' }), true);
  assert.equal(isDayRestrictionError({ path: '/general/backend_url' }), false);
  assert.equal(isDayRestrictionError(undefined), false);
});

test('the HTML fallback is warned about only when a restriction is on', () => {
  const config = fresh();
  config.general.accessibility.generateHtmlFallback = true;
  assert.deepEqual(collectDayRestrictionWarnings(config), []);
  setDayRestrictionMode(config.general, 'weekday_weekend');
  assert.equal(collectDayRestrictionWarnings(config).length, 1);
  config.general.accessibility.generateHtmlFallback = false;
  assert.deepEqual(collectDayRestrictionWarnings(config), []);
});

test('the block survives a JSON round trip', () => {
  const config = fresh();
  setDayRestrictionMode(config.general, 'weekday_weekend');
  setWindowHours(config.general, 72);
  const back = JSON.parse(JSON.stringify(config));
  assert.equal(getDayRestrictionMode(back), 'weekday_weekend');
  assert.equal(back.general.day_restriction.window_hours, 72);
});

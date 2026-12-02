// Day restriction (ELiDDI epic #294): limits which Diary days a Respondent can
// fill in. One block in config.general, defined by ELiDDI's config schema
// (definitions.dayRestriction):
//   mode          'any' | 'fixed' | 'weekday_weekend'
//   fixed_days    fixed only, required there: exactly 2 distinct YYYY-MM-DD
//   window_hours  weekday_weekend only: whole multiples of 24, absent = 48
//   cutoff_date   weekday_weekend only: the latest day that can be filled in
// Fields that belong to another mode are rejected by the schema, and mode 'any'
// (or the block absent) means no limit - so 'any' writes no block at all and a
// config that predates this is unchanged. Pure helpers for the General tab and
// the export check; tested by dayRestriction.test.mjs (node --test).

export const DAY_RESTRICTION_MODES = [
  { value: 'any', label: 'No limit (any day)' },
  { value: 'weekday_weekend', label: 'One weekday and one weekend day, within a window' },
  { value: 'fixed', label: 'Two fixed days, the same for everyone' },
];

export const DEFAULT_WINDOW_HOURS = 48;
const PREFIX = '/general/day_restriction';

export const DAY_RESTRICTION_BLOCKED =
  'The day restriction is not valid, so nothing was exported. Fix the issues listed under Validation first.';

export function getDayRestrictionMode(config) {
  return config?.general?.day_restriction?.mode ?? 'any';
}

// Moves `general` to a mode, keeping only what that mode allows (what the other
// modes held is dropped: the schema would reject it). 'any' removes the block.
// Fixed starts with two empty dates to fill in; weekday_weekend with no extras
// (the window then defaults to 48 hours in ELiDDI).
export function setDayRestrictionMode(general, mode) {
  const before = general.day_restriction;
  if (mode === 'any') {
    delete general.day_restriction;
  } else if (mode === 'fixed') {
    const days = Array.isArray(before?.fixed_days) ? [...before.fixed_days] : ['', ''];
    general.day_restriction = { mode, fixed_days: days };
  } else if (mode === 'weekday_weekend') {
    general.day_restriction = { mode };
  } else {
    throw new Error(`Unknown day restriction mode: ${mode}`);
  }
}

// one of the two fixed dates ('' while it is being typed)
export function setFixedDay(general, index, value) {
  if (general.day_restriction?.mode !== 'fixed') {
    throw new Error('fixed days only apply to mode fixed');
  }
  if (index !== 0 && index !== 1) {
    throw new Error(`Fixed day index must be 0 or 1, not ${index}`);
  }
  const days = general.day_restriction.fixed_days ?? ['', ''];
  days[index] = value;
  general.day_restriction.fixed_days = days;
}

// undefined or '' removes the setting so the block stays minimal
export function setWindowHours(general, hours) {
  setOptional(general, 'window_hours', hours === '' ? undefined : hours);
}

export function setCutoffDate(general, date) {
  setOptional(general, 'cutoff_date', date === '' ? undefined : date);
}

function setOptional(general, key, value) {
  if (general.day_restriction?.mode !== 'weekday_weekend') {
    throw new Error(`${key} only applies to mode weekday_weekend`);
  }
  if (value === undefined) {
    delete general.day_restriction[key];
  } else {
    general.day_restriction[key] = value;
  }
}

// does this YYYY-MM-DD name a real day? (the schema's pattern accepts 2026-02-31)
export function isRealDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// What the schema cannot say: a date must be a real day. Shaped like the
// validator's errors: { path, message }.
export function collectDayRestrictionProblems(config) {
  const restriction = config?.general?.day_restriction;
  if (!restriction) return [];
  const problems = [];
  const check = (path, value) => {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isRealDate(value)) {
      problems.push({ path, message: `${value} is not a real date` });
    }
  };
  const days = Array.isArray(restriction.fixed_days) ? restriction.fixed_days : [];
  days.forEach((day, i) => check(`${PREFIX}/fixed_days/${i}`, day));
  check(`${PREFIX}/cutoff_date`, restriction.cutoff_date);
  return problems;
}

// Does this error belong to the day restriction? (such an error blocks an export)
export function isDayRestrictionError(error) {
  return typeof error?.path === 'string' && error.path.startsWith(PREFIX);
}

// Advisory only, shaped like the validator's errors.
export function collectDayRestrictionWarnings(config) {
  if (getDayRestrictionMode(config) === 'any') return [];
  const warnings = [];
  if (config.general.accessibility?.generateHtmlFallback === true) {
    warnings.push({
      path: '/general/accessibility/generateHtmlFallback',
      message: 'is on, but is ignored with a day restriction: a plain HTML form cannot limit which days are filled in.',
    });
  }
  return warnings;
}

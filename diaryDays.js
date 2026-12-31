// How many days the study collects, and where a Respondent goes after each submitted day
// (ELiDDI epic #528, ADR 0013). Two optional settings in config.general, defined by ELiDDI's
// config schema:
//   diary_days          whole number >= 1, absent = 2: the N in "n of N days". A count only.
//   redirect_after_day  'thank_you_page' | 'url' | 'questionnaire', absent = primary_redirect_url
//                       exactly as before
// Pure helpers for the General tab; tested by diaryDays.test.mjs (node --test).
import { getDayRestrictionMode } from './dayRestriction.js';
import { getQuestionnaireUrl } from './questionnaire.js';
import { isServerAccountsOn } from './serverAccounts.js';

export const DEFAULT_DIARY_DAYS = 2;

// the value of the select when nothing is set: ELiDDI then does what it always did
export const REDIRECT_AS_BEFORE = '';

const REDIRECT_OPTIONS = {
  [REDIRECT_AS_BEFORE]: 'Go to the Primary redirect URL, as before',
  thank_you_page: 'Show the diary’s own thank-you page',
  url: 'Go to the Primary redirect URL, with a link back to the diary',
  questionnaire: 'Go to the study’s questionnaire',
};

// The number the field shows: what the study will use, so an empty setting reads as 2.
export function getDiaryDays(config) {
  const days = config?.general?.diary_days;
  return Number.isInteger(days) && days >= 1 ? days : DEFAULT_DIARY_DAYS;
}

// Writes the count, or removes the setting when the field is emptied or set to the default
// (so a study that asks for two days is exactly as before). Any other number is written as
// typed, even one the schema will refuse (0, 2.5): the Validation panel says what is wrong
// rather than the field silently changing what was typed.
export function setDiaryDays(general, value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === DEFAULT_DIARY_DAYS) {
    delete general.diary_days;
  } else {
    general.diary_days = value;
  }
}

export function getRedirectAfterDay(config) {
  const value = config?.general?.redirect_after_day;
  return typeof value === 'string' && value in REDIRECT_OPTIONS ? value : REDIRECT_AS_BEFORE;
}

// '' removes the setting; a value ELiDDI does not know is a mistake in the caller.
export function setRedirectAfterDay(general, value) {
  if (value === REDIRECT_AS_BEFORE || value === undefined || value === null) {
    delete general.redirect_after_day;
    return;
  }
  if (!(value in REDIRECT_OPTIONS)) {
    throw new Error(`Unknown redirect after a day: ${value}`);
  }
  general.redirect_after_day = value;
}

// The choices for the select, as { value, label }. The questionnaire is offered only when the
// study has one (a questionnaire URL and server accounts), or when it is already chosen, so a
// choice does not vanish from under the researcher.
export function redirectAfterDayOptions(config) {
  const questionnaireReady = getQuestionnaireUrl(config).trim() !== '' && isServerAccountsOn(config);
  const current = getRedirectAfterDay(config);
  return Object.entries(REDIRECT_OPTIONS)
    .filter(([value]) => value !== 'questionnaire' || questionnaireReady || current === 'questionnaire')
    .map(([value, label]) => ({ value, label }));
}

// Advisory only, in the words of what to do; the live schema reports the invalid ones as errors
// too. Shaped like the validator's errors: { path, message }.
export function collectDiaryDaysWarnings(config) {
  const general = config?.general ?? {};
  const warnings = [];

  const days = general.diary_days;
  const mode = getDayRestrictionMode(config);
  if (days !== undefined && days !== DEFAULT_DIARY_DAYS && (mode === 'fixed' || mode === 'weekday_weekend')) {
    warnings.push({
      path: '/general/diary_days',
      message:
        'is not 2, but a fixed or weekday and weekend day restriction is always two days. Set Diary days to 2 (or empty), or choose "No limit" for a longer study.',
    });
  }

  const primary = typeof general.primary_redirect_url === 'string' ? general.primary_redirect_url.trim() : '';
  switch (getRedirectAfterDay(config)) {
    case 'url':
      if (primary === '') {
        warnings.push({
          path: '/general/redirect_after_day',
          message:
            'sends Respondents to the Primary redirect URL, but that is empty. Fill it in, or choose another place to go.',
        });
      }
      break;
    case 'questionnaire':
      if (getQuestionnaireUrl(config).trim() === '') {
        warnings.push({
          path: '/general/redirect_after_day',
          message:
            'sends Respondents to the questionnaire, but the study has none. Fill in the Questionnaire URL (it needs server accounts and a Backend URL), or choose another place to go.',
        });
      }
      break;
    case 'thank_you_page':
      if (primary !== '') {
        warnings.push({
          path: '/general/primary_redirect_url',
          message:
            'is not used while Respondents are shown the diary’s own thank-you page after each day. It is kept in the config.',
        });
      }
      break;
    default:
  }
  return warnings;
}

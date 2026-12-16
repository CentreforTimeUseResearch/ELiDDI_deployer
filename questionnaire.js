// The study's questionnaire (ELiDDI ADR 0012, Decision 7): a separate app that
// shares the backend and the login with the diary. One setting in
// config.general, defined by ELiDDI's config schema:
//   questionnaire  { url }, the questionnaire app's address (http(s)://...)
// The schema requires general.server_accounts to be true and general.backend_url
// to be set whenever it is present. Pure helpers for the General tab; tested by
// questionnaire.test.mjs (node --test).

export function getQuestionnaireUrl(config) {
  const url = config?.general?.questionnaire?.url;
  return typeof url === 'string' ? url : '';
}

// Writes the setting, or removes it when the field is emptied (so a study
// without a questionnaire is exactly as before). The address is written as
// typed, apart from surrounding spaces.
export function setQuestionnaireUrl(general, value) {
  const url = typeof value === 'string' ? value.trim() : '';
  if (url === '') {
    delete general.questionnaire;
  } else {
    general.questionnaire = { url };
  }
}

// Advisory only: the schema check reports these as errors too, in its own words;
// this says what to do. Shaped like the validator's errors: { path, message }.
export function collectQuestionnaireWarnings(config) {
  const url = getQuestionnaireUrl(config).trim();
  if (url === '') {
    return [];
  }
  const general = config.general;
  const warnings = [];

  if (general.server_accounts !== true) {
    warnings.push({
      path: '/general/server_accounts',
      message:
        'must be on for a questionnaire: Respondents reach it from the diary after logging in. Tick "Respondents log in to a backend (server accounts)".',
    });
  }
  if (typeof general.backend_url !== 'string' || general.backend_url.trim() === '') {
    warnings.push({
      path: '/general/backend_url',
      message:
        'is needed for a questionnaire: the diary and the questionnaire share this backend. Fill in the Backend URL.',
    });
  }
  if (/^http:\/\//i.test(url)) {
    warnings.push({
      path: '/general/questionnaire/url',
      message:
        'uses http://. A diary served over https will not send Respondents to an http page without a warning, and the login token travels in the address. Use https:// except for testing on your own machine.',
    });
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(url)) {
    warnings.push({
      path: '/general/questionnaire/url',
      message:
        'points at this computer, so it will only work for you. Use the questionnaire’s public address for a real study.',
    });
  }
  return warnings;
}

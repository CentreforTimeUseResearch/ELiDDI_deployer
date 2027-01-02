import { h, textField, textAreaField, numberField, checkboxField, selectField, colorField, listSection } from './dom.js';
import {
  createBlankConfig,
  createBlankDimension,
  createBlankCategory,
  createBlankActivity,
  createBlankChildItem,
  createBlankOnboardingStep,
} from './model.js';
import { validateConfig } from './validator.js';
import { collectHtmlWarnings } from './htmlWarnings.js';
import {
  ACCOUNTS_DEPLOY_WARNING,
  collectAccountsWarnings,
  isServerAccountsOn,
  setServerAccounts,
} from './serverAccounts.js';
import { collectQuestionnaireWarnings, getQuestionnaireUrl, setQuestionnaireUrl } from './questionnaire.js';
import {
  ALT_MAX,
  LOGO_FILE_TYPES,
  WELCOME_MAX,
  collectLoginWarnings,
  dispatchProblem,
  dispatchSummary,
  getLogin,
  getLogoSource,
  logoBudget,
  logoFileBytes,
  setLogo,
  setLogoAlt,
  setWelcomeText,
} from './loginBranding.js';
import { logoFromFile } from './logoFile.js';
import {
  collectDiaryDaysWarnings,
  getDiaryDays,
  getRedirectAfterDay,
  redirectAfterDayOptions,
  setDiaryDays,
  setRedirectAfterDay,
} from './diaryDays.js';
import {
  DAY_RESTRICTION_BLOCKED,
  DAY_RESTRICTION_MODES,
  DEFAULT_WINDOW_HOURS,
  collectDayRestrictionProblems,
  collectDayRestrictionWarnings,
  getDayRestrictionMode,
  isDayRestrictionError,
  setCutoffDate,
  setDayRestrictionMode,
  setFixedDay,
  setWindowHours,
} from './dayRestriction.js';
import {
  collectHtmlFallbackWarnings,
  isHtmlFallbackOn,
  needsBackendUrl,
  setHtmlFallback,
} from './htmlFallback.js';
import {
  VALIDATION_LEVELS,
  VALIDATION_RULES,
  getValidationLevel,
  setValidationLevel,
} from './validationRules.js';

const ELIDDI_OWNER = 'CentreforTimeUseResearch';
const ELIDDI_REPO = 'ELiDDI';
// Fetched live from ELiDDI's main branch rather than kept as a local copy -
// this repo used to hand-duplicate the config shape (in the old config.js),
// which could silently drift from what ELiDDI's build actually validates.
const SCHEMA_URL = `https://raw.githubusercontent.com/${ELIDDI_OWNER}/${ELIDDI_REPO}/main/config/config.schema.json`;

const state = {
  config: createBlankConfig(),
  schema: null,
  fileHandle: null,
};

// ---- Undo/redo ----
// Coarse-grained on purpose: snapshots are debounced so a burst of keystrokes
// collapses into one undo step instead of one per character.
const history = { entries: [], index: -1 };
let historyTimer = null;

function pushHistorySnapshot() {
  const snapshot = JSON.stringify(state.config);
  if (history.entries[history.index] === snapshot) return;
  history.entries = history.entries.slice(0, history.index + 1);
  history.entries.push(snapshot);
  if (history.entries.length > 50) history.entries.shift();
  history.index = history.entries.length - 1;
  updateUndoRedoButtons();
}

function pushHistorySnapshotDebounced() {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(pushHistorySnapshot, 500);
}

function resetHistory() {
  clearTimeout(historyTimer);
  history.entries = [JSON.stringify(state.config)];
  history.index = 0;
  updateUndoRedoButtons();
}

function undo() {
  clearTimeout(historyTimer);
  pushHistorySnapshot();
  if (history.index <= 0) return;
  history.index -= 1;
  state.config = JSON.parse(history.entries[history.index]);
  render({ skipHistory: true });
}

function redo() {
  if (history.index >= history.entries.length - 1) return;
  history.index += 1;
  state.config = JSON.parse(history.entries[history.index]);
  render({ skipHistory: true });
}

function updateUndoRedoButtons() {
  document.getElementById('undo-btn').disabled = history.index <= 0;
  document.getElementById('redo-btn').disabled = history.index >= history.entries.length - 1;
}

const tabsEl = document.getElementById('tabs');
const panelsEl = document.getElementById('panels');
const validationEl = document.getElementById('validation-results');
const schemaBannerEl = document.getElementById('schema-banner');
const jsonPreviewEl = document.getElementById('json-preview');
const fileInput = document.getElementById('file-input');

const TABS = [
  { id: 'general', label: 'General', render: renderGeneralTab },
  { id: 'onboarding', label: 'Onboarding', render: renderOnboardingTab },
  { id: 'timeline', label: 'Timeline', render: renderTimelineTab },
  { id: 'validation', label: 'Validation', render: renderValidationTab },
];

let activeTabId = TABS[0].id;

function onChange() {
  updateValidation();
  updateJsonPreview();
  pushHistorySnapshotDebounced();
}

// the schema's errors, plus what it cannot say (a date must be a real day)
function currentValidationErrors() {
  const fromSchema = state.schema ? validateConfig(state.schema, state.config) : [];
  return [...fromSchema, ...collectDayRestrictionProblems(state.config)];
}

// An invalid day restriction stops an export (Save, Deploy) rather than asking:
// the study would not behave as the researcher meant. Works without the schema,
// which still catches missing dates and impossible ones.
function dayRestrictionIsInvalid() {
  const config = state.config;
  const mode = getDayRestrictionMode(config);
  const found = currentValidationErrors().some(isDayRestrictionError);
  if (found) return true;
  if (mode === 'fixed') {
    const days = config.general.day_restriction.fixed_days ?? [];
    return days.length !== 2 || days.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d)) || days[0] === days[1];
  }
  return false;
}

function updateValidation() {
  validationEl.innerHTML = '';
  renderSchemaResults();
  renderHtmlWarnings();
  updateAccountsDeployWarning();
  updateDispatchSize();
  updateLogoRoom();
}

// beside the Deploy button: GitHub refuses a deploy whose config is too big
function updateDispatchSize() {
  const el = document.getElementById('dispatch-size');
  const summary = dispatchSummary(state.config, document.getElementById('researcher-email').value.trim());
  el.textContent = summary.text;
  el.className = summary.level === 'ok' ? 'hint' : summary.level === 'near' ? 'warning' : 'invalid';
}

// beside the Deploy button: publishing does not set up the backend
function updateAccountsDeployWarning() {
  const el = document.getElementById('accounts-deploy-warning');
  el.hidden = !isServerAccountsOn(state.config);
  el.textContent = ACCOUNTS_DEPLOY_WARNING;
}

// advisory only: unlike schema errors these do not make the config invalid
function renderHtmlWarnings() {
  const warnings = [
    ...collectHtmlWarnings(state.config),
    ...collectAccountsWarnings(state.config),
    ...collectQuestionnaireWarnings(state.config),
    ...collectLoginWarnings(state.config, document.getElementById('researcher-email').value.trim()),
    ...collectDayRestrictionWarnings(state.config),
    ...collectDiaryDaysWarnings(state.config),
    ...collectHtmlFallbackWarnings(state.config),
  ];
  if (warnings.length === 0) return;
  validationEl.append(
    h('p', { class: 'warning' }, `${warnings.length} warning${warnings.length === 1 ? '' : 's'}:`),
    h(
      'ul',
      { class: 'error-list' },
      warnings.map((w) => h('li', {}, [h('code', {}, w.path), ` ${w.message}`]))
    )
  );
}

function renderSchemaResults() {
  if (!state.schema) {
    validationEl.append(h('p', { class: 'hint' }, 'Schema not loaded - see banner above.'));
    return;
  }
  const errors = currentValidationErrors();
  if (errors.length === 0) {
    validationEl.append(h('p', { class: 'valid' }, `Valid against config.schema.json`));
    return;
  }
  validationEl.append(
    h('p', { class: 'invalid' }, `${errors.length} issue${errors.length === 1 ? '' : 's'} found:`),
    h(
      'ul',
      { class: 'error-list' },
      errors.map((e) => h('li', {}, [h('code', {}, e.path || '/'), ` ${e.message}`]))
    )
  );
}

function updateJsonPreview() {
  jsonPreviewEl.textContent = JSON.stringify(state.config, null, 2);
}

function renderTabs() {
  tabsEl.innerHTML = '';
  TABS.forEach((tab) => {
    tabsEl.append(
      h(
        'button',
        {
          type: 'button',
          class: `tab-btn${tab.id === activeTabId ? ' active' : ''}`,
          onClick: () => {
            activeTabId = tab.id;
            renderTabs();
            renderActivePanel();
          },
        },
        tab.label
      )
    );
  });
}

function renderActivePanel() {
  panelsEl.innerHTML = '';
  const tab = TABS.find((t) => t.id === activeTabId);
  panelsEl.append(tab.render());
}

// ---- General tab ----

// ---- Login screen branding (ELiDDI #358, #359) ----

// what the last logo upload said, shown under the picker
let logoNote = null; // { text, kind: 'valid' | 'invalid' }
let logoPreviewEl = null;
let logoRoomEl = null;

function currentEmail() {
  return document.getElementById('researcher-email').value.trim();
}

function updateLogoRoom() {
  if (!logoRoomEl) return;
  const budget = logoBudget(state.config, currentEmail());
  logoRoomEl.textContent = `Room for an uploaded logo: up to ${budget.toLocaleString('en-GB')} characters once encoded, about a ${(logoFileBytes(budget) / 1024).toFixed(1)} KB image. A bigger picture is shrunk to fit; GitHub limits what a deploy can carry.`;
}

// the preview, the way the logo was chosen, and a button to remove it
function refreshLogoPreview() {
  if (!logoPreviewEl) return;
  const { logo, logoAlt } = getLogin(state.config);
  const source = getLogoSource(state.config);
  logoPreviewEl.innerHTML = '';
  if (logoNote) {
    logoPreviewEl.append(h('p', { class: logoNote.kind === 'invalid' ? 'invalid' : 'valid' }, logoNote.text));
  }
  if (source === 'none') return;
  logoPreviewEl.append(
    h('div', { class: 'logo-preview' }, [
      h('img', { src: logo, alt: logoAlt || 'Logo preview' }),
      h('div', {}, [
        h(
          'p',
          { class: 'hint' },
          source === 'upload'
            ? `Uploaded image, stored in the config (${logo.length.toLocaleString('en-GB')} characters).`
            : 'Hosted at the address below. If it is moved or taken down the login screen loses its logo.'
        ),
        h(
          'button',
          {
            type: 'button',
            onClick: () => {
              setLogo(state.config.general, '');
              logoNote = null;
              onChange();
              renderActivePanel();
            },
          },
          'Remove logo'
        ),
      ]),
    ])
  );
}

async function chooseLogoFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  logoNote = { text: 'Preparing the logo…', kind: 'valid' };
  refreshLogoPreview();
  const result = await logoFromFile(file, logoBudget(state.config, currentEmail()));
  if (result.ok) {
    setLogo(state.config.general, result.url);
    logoNote = { text: result.note, kind: 'valid' };
  } else {
    logoNote = { text: result.message, kind: 'invalid' };
  }
  onChange();
  refreshLogoPreview();
}

// A welcome text and a logo for the login screen. Nothing set writes nothing,
// so a study without them is exactly as before.
function renderLoginBranding(g) {
  const login = getLogin(state.config);
  const source = getLogoSource(state.config);
  const fileInputEl = h('input', { type: 'file', accept: LOGO_FILE_TYPES.join(',') });
  fileInputEl.addEventListener('change', () => chooseLogoFile(fileInputEl));
  logoPreviewEl = h('div', {});
  logoRoomEl = h('small', { class: 'hint' });
  const fieldset = h('fieldset', {}, [
    h('legend', {}, 'Login screen'),
    h(
      'p',
      { class: 'hint' },
      'ELiDDI-specific extension. Words and a logo shown on the login screen, so Respondents can see whose study it is. The login screen only exists when server accounts are on. Leave everything empty to keep the plain login.'
    ),
    textAreaField('Welcome text', login.welcomeText, (v) => (setWelcomeText(g, v), onChange()), {
      rows: 3,
      hint: `Plain text, up to ${WELCOME_MAX} characters, shown above the login form. Web addresses and formatting are not interpreted. Leave empty for none.`,
    }),
    h('label', { class: 'field' }, [
      h('span', { class: 'field-label' }, 'Logo (PNG, JPEG, WebP or SVG)'),
      fileInputEl,
      h(
        'small',
        { class: 'hint' },
        'A picture larger than 200 × 120 is shrunk to fit, and made smaller still if the deploy would otherwise be too big for GitHub. An SVG is not resized: it must be small enough as it is. Choosing a file replaces the current logo.'
      ),
      logoRoomEl,
    ]),
    textField(
      'Or a logo hosted at an https:// address',
      source === 'url' ? login.logo : '',
      (v) => {
        setLogo(g, v);
        logoNote = null;
        onChange();
        refreshLogoPreview();
      },
      {
        type: 'url',
        placeholder: 'https://your-organisation.org/logo.png',
        hint: 'An alternative for a logo too big to upload. Every Respondent’s browser then contacts that website when the login screen opens, and the logo disappears if the image is moved or removed. Typing here replaces an uploaded logo.',
      }
    ),
    textField('Logo description (alt text)', login.logoAlt, (v) => (setLogoAlt(g, v), onChange(), refreshLogoPreview()), {
      placeholder: 'Mumtime study logo',
      hint: `Read aloud to Respondents who cannot see the logo. Required when there is a logo, up to ${ALT_MAX} characters.`,
    }),
    logoPreviewEl,
  ]);
  refreshLogoPreview();
  updateLogoRoom();
  return fieldset;
}

// How many days the study collects, and where a Respondent goes after each submitted day
// (ELiDDI epic #528). Neither writes anything at its default, so a config that predates them
// is unchanged.
function renderAfterDay(g) {
  return h('fieldset', {}, [
    h('legend', {}, 'Days and what happens after each'),
    numberField('Diary days', getDiaryDays(state.config), (v) => (setDiaryDays(g, v), onChange()), {
      step: 1,
      hint: 'ELiDDI-specific extension. How many days you collect from each Respondent: the N in "completed 1 of N days". Empty or 2 is the default. It only counts: it does not choose which days can be filled in. A day restriction (fixed days, or a weekday and a weekend day) is always two days, so use "No limit" above for a longer study.',
    }),
    selectField(
      'After each submitted day',
      getRedirectAfterDay(state.config),
      redirectAfterDayOptions(state.config),
      (v) => (setRedirectAfterDay(g, v), onChange()),
      {
        hint: 'ELiDDI-specific extension. "As before" sends the Respondent to the Primary redirect URL, unchanged. The diary’s own thank-you page says how many days are done and, while some are left, leads back to the diary. The link-back choice adds the diary’s address to the Primary redirect URL as ?return=, so a survey there can send the Respondent back. The questionnaire choice appears once the study has a Questionnaire URL and server accounts; the Respondent arrives already logged in, as at the start of the diary.',
      }
    ),
  ]);
}

// Limits which days a Respondent can fill in (ELiDDI epic #294). Mode "any" writes
// nothing, so a config that predates this is unchanged.
function renderDayRestriction(g) {
  const mode = getDayRestrictionMode(state.config);
  const restriction = g.day_restriction;
  const rerender = () => {
    onChange();
    renderActivePanel(); // shows the fields that belong to the new mode
  };
  return h('fieldset', {}, [
    h('legend', {}, 'Day restriction'),
    selectField(
      'Which days can a Respondent fill in?',
      mode,
      DAY_RESTRICTION_MODES,
      (v) => {
        setDayRestrictionMode(g, v);
        rerender();
      },
      {
        hint: 'ELiDDI-specific extension. No limit is the default. Any limit leaves out the link to the no-JavaScript version (HTML fallback), because a plain form cannot limit which days are filled in.',
      }
    ),
    mode === 'weekday_weekend'
      ? h('div', {}, [
          h(
            'p',
            { class: 'hint' },
            'A Respondent fills in one weekday and one weekend day. Once one is complete, only the other kind is open. A day that is started but not completed is deleted from their device when it falls out of the window.'
          ),
          numberField('Window (hours)', restriction.window_hours, (v) => (setWindowHours(g, v), onChange()), {
            step: 24,
            hint: `How far back a day stays open: today plus this many hours of earlier days. A multiple of 24, at least 24. Empty means ${DEFAULT_WINDOW_HOURS} (today, yesterday and the day before).`,
          }),
          textField('Last day (optional)', restriction.cutoff_date, (v) => (setCutoffDate(g, v), onChange()), {
            type: 'date',
            hint: 'The latest day that can be filled in. Empty means no last day.',
          }),
        ])
      : null,
    mode === 'fixed'
      ? h('div', {}, [
          h(
            'p',
            { class: 'hint' },
            'Exactly two days, the same for every Respondent, in either order. There is no window and nothing is deleted. A day that has not arrived yet cannot be filled in.'
          ),
          textField('First day', restriction.fixed_days?.[0], (v) => (setFixedDay(g, 0, v), onChange()), {
            type: 'date',
          }),
          textField('Second day', restriction.fixed_days?.[1], (v) => (setFixedDay(g, 1, v), onChange()), {
            type: 'date',
            hint: 'Must be a different day from the first.',
          }),
        ])
      : null,
  ]);
}

function renderGeneralTab() {
  const g = state.config.general;
  const wrapper = h('div', { class: 'panel' });

  wrapper.append(
    h('fieldset', {}, [
      h('legend', {}, 'General'),
      textField('Experiment ID', g.experimentID, (v) => ((g.experimentID = v), onChange())),
      textField('App name', g.app_name, (v) => ((g.app_name = v), onChange())),
      textField('Version', g.version, (v) => ((g.version = v), onChange()), {
        placeholder: '1.0.0',
      }),
      textField('Author', g.author, (v) => ((g.author = v), onChange())),
      textField('Language', g.language, (v) => ((g.language = v), onChange()), {
        placeholder: 'en',
        hint: 'Two-letter language code.',
      }),
      checkboxField('Show onboarding instructions', g.instructions, (v) => ((g.instructions = v), onChange()), {
        hint: 'Boolean toggle - the actual step text lives in the Onboarding tab, not here.',
      }),
      textField(
        'Primary redirect URL',
        g.primary_redirect_url,
        (v) => ((g.primary_redirect_url = v), onChange()),
        {
          hint: 'Where a Respondent goes after each submitted day when "After each submitted day" below says to go to this address. Not used while the diary shows its own thank-you page.',
        }
      ),
      textField(
        'Submit completed diary URL',
        g.submit_completed_diary_url,
        (v) => ((g.submit_completed_diary_url = v), onChange()),
        {
          hint: 'Where a completed diary is sent, as JSON. If empty, ELiDDI shows no "Diary complete" button. Ignored when server accounts are on: the diary then goes to the backend.',
        }
      ),
      checkboxField('Fallback to CSV', g.fallbackToCSV, (v) => ((g.fallbackToCSV = v), onChange())),
    ])
  );

  // the address is needed by server accounts and by the HTML fallback (Accessibility),
  // so it has its own box, shown only while either is on, rather than sitting under one of them
  if (needsBackendUrl(state.config)) {
    wrapper.append(
      h('fieldset', {}, [
        h('legend', {}, 'Backend'),
        textField('Backend URL', g.backend_url, (v) => ((g.backend_url = v.trim()), onChange()), {
          type: 'url',
          placeholder: 'https://diary.example.org',
          hint: 'Base address of your ELiDDI backend, starting with https:// (a path is allowed, a trailing slash does not matter). Needed for server accounts and for the HTML fallback.',
        }),
      ])
    );
  }

  wrapper.append(
    h('fieldset', {}, [
      h('legend', {}, 'Server accounts'),
      checkboxField(
        'Respondents log in to a backend (server accounts)',
        isServerAccountsOn(state.config),
        (v) => {
          setServerAccounts(g, v);
          onChange();
          renderActivePanel(); // shows or hides the backend URL
        },
        {
          hint: 'ELiDDI-specific extension. A Respondent can start a diary on one device and finish it on another, with the diary kept on an ELiDDI backend server. Off by default: the diary then lives only in the Respondent’s browser. You must have a correctly configured backend; see the ELiDDI_backend repository.',
        }
      ),
      textField('Questionnaire URL', getQuestionnaireUrl(state.config), (v) => (setQuestionnaireUrl(g, v), onChange()), {
        type: 'url',
        placeholder: 'https://your-organisation.github.io/ELiDDI_questionnaire/',
        hint: 'Optional. The address of this study’s questionnaire (the ELiDDI_questionnaire app). Respondents log in to the diary first; until they have submitted the questionnaire the diary shows a button that takes them to it, and they come back to the diary afterwards. Needs server accounts and a Backend URL, because the diary and the questionnaire share the backend. Leave empty for a study with no questionnaire.',
      }),
    ])
  );

  wrapper.append(renderLoginBranding(g));

  wrapper.append(renderDayRestriction(g));

  wrapper.append(renderAfterDay(g));

  wrapper.append(
    h('fieldset', {}, [
      h('legend', {}, 'Accessibility'),
      checkboxField(
        'Link to a no-JavaScript version (HTML fallback)',
        isHtmlFallbackOn(state.config),
        (v) => {
          setHtmlFallback(g, v);
          onChange();
          renderActivePanel(); // shows or hides the backend URL
        },
        {
          hint: 'Adds a link to a simpler version of the diary for Respondents who cannot use JavaScript. That version is served by your ELiDDI backend, so this needs a Backend URL (it appears when you tick this). With no backend there is no no-JavaScript version. Off by default; the JavaScript diary works either way. The link is left out when server accounts or a day restriction is on.',
        }
      ),
      checkboxField(
        'Enable reduced motion',
        g.accessibility?.enableReducedMotion,
        (v) => ((g.accessibility.enableReducedMotion = v), onChange())
      ),
      checkboxField(
        'Enable high contrast',
        g.accessibility?.enableHighContrast,
        (v) => ((g.accessibility.enableHighContrast = v), onChange())
      ),
      checkboxField(
        'Enable forced colors',
        g.accessibility?.enableForcedColors,
        (v) => ((g.accessibility.enableForcedColors = v), onChange())
      ),
      numberField(
        'Autoscroll speed',
        g.accessibility?.autoscrollSpeed,
        (v) => ((g.accessibility.autoscrollSpeed = v), onChange()),
        { hint: 'ELiDDI-specific extension, not part of the upstream O-TUD spec.' }
      ),
    ])
  );

  wrapper.append(
    h('fieldset', {}, [
      h('legend', {}, 'Day boundary'),
      textField(
        'Day boundary (HH:MM)',
        state.config.day_boundary,
        (v) => ((state.config.day_boundary = v), onChange()),
        { placeholder: '04:00', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', hint: 'Top-level field, not under General.' }
      ),
    ])
  );

  return wrapper;
}

// ---- Onboarding tab ----

function renderOnboardingTab() {
  const wrapper = h('div', { class: 'panel' });
  wrapper.append(
    listSection({
      title: 'Onboarding steps',
      items: state.config.instructions,
      itemLabel: 'step',
      createItem: createBlankOnboardingStep,
      onChange,
      renderItem: renderOnboardingStep,
      getSummary: (step) => step.title || '(untitled step)',
    })
  );
  return wrapper;
}

function renderOnboardingStep(step) {
  const spotlight = (step.spotlight ||= [0, 0, 0]);
  return h('div', { class: 'item-fields' }, [
    textField('Title', step.title, (v) => ((step.title = v), onChange()), {
      hint: 'Plain text. ELiDDI escapes it, so HTML tags would show as typed.',
    }),
    textAreaField('Text', step.text, (v) => ((step.text = v), onChange()), {
      hint: 'HTML, shown in the diary exactly as written (not escaped). Use tags such as <strong>, <em> and <br>, and close every tag you open. Do not paste markup you do not trust.',
    }),
    h('div', { class: 'field-row' }, [
      numberField('Spotlight X', spotlight[0], (v) => ((spotlight[0] = v), onChange())),
      numberField('Spotlight Y', spotlight[1], (v) => ((spotlight[1] = v), onChange())),
      numberField('Spotlight radius', spotlight[2], (v) => ((spotlight[2] = v), onChange())),
    ]),
    textField('Modal top (optional)', step.modalTop, (v) => ((step.modalTop = v || undefined), onChange())),
    textField('Show panel (optional)', step.showPanel, (v) => ((step.showPanel = v || undefined), onChange())),
  ]);
}

// ---- Validation tab ----

function renderValidationTab() {
  return h('div', { class: 'panel' }, [
    h('fieldset', {}, [
      h('legend', {}, 'Validation'),
      h('p', { class: 'hint' }, [
        h('strong', {}, 'Hard'),
        ' checks stop the participant submitting the diary until they pass. ',
        h('strong', {}, 'Soft'),
        ' checks ask "are you sure?" but still let them submit. ',
        h('strong', {}, 'Off'),
        ' checks are not applied.',
      ]),
      h(
        'p',
        { class: 'hint' },
        'Minimum sleep and Some eating or drinking look for activities coded 101 (sleeping) and 104 (eating, drinking) in the Primary and Secondary activity timelines. A study without those activities will always fail them.'
      ),
      ...VALIDATION_RULES.map((rule) =>
        selectField(
          rule.name,
          getValidationLevel(state.config, rule.id),
          VALIDATION_LEVELS,
          (level) => (setValidationLevel(state.config, rule.id, level), onChange()),
          { hint: rule.description }
        )
      ),
    ]),
  ]);
}

// ---- Timeline tab ----

function renderTimelineTab() {
  const wrapper = h('div', { class: 'panel' });
  wrapper.append(
    h(
      'p',
      { class: 'hint' },
      'Order here controls display order in ELiDDI (which dimension shows first, and the picker’s sequence) - no dimension needs to be at a specific position.'
    ),
    listSection({
      title: 'Dimensions',
      items: state.config.timeline,
      itemLabel: 'dimension',
      minItems: 5,
      createItem: () => createBlankDimension(''),
      onChange,
      renderItem: renderDimension,
      getSummary: (dim) => `${dim.name || '(unnamed dimension)'} — ${(dim.categories || []).length} categories`,
    })
  );
  return wrapper;
}

function renderDimension(dim) {
  return h('div', { class: 'item-fields dimension' }, [
    textField('Name', dim.name, (v) => ((dim.name = v), onChange())),
    textField('Description', dim.description, (v) => ((dim.description = v), onChange())),
    textField('Instruction (optional)', dim.instruction, (v) => ((dim.instruction = v || undefined), onChange())),
    selectField('Mode', dim.mode, ['single-choice', 'multiple-choice'], (v) => ((dim.mode = v), onChange())),
    textField('Min coverage', dim.min_coverage, (v) => ((dim.min_coverage = v), onChange()), {
      pattern: '^\\d+$',
      hint: 'A string of digits (e.g. "10"), not a number.',
    }),
    checkboxField(
      'Allow free text',
      dim.allow_free_text,
      (v) => ((dim.allow_free_text = v), onChange())
    ),
    listSection({
      title: 'Categories',
      items: (dim.categories ||= []),
      itemLabel: 'category',
      createItem: createBlankCategory,
      onChange,
      renderItem: renderCategory,
      getSummary: (cat) => `${cat.name || '(unnamed category)'} — ${(cat.activities || []).length} activities`,
      defaultCollapsed: true,
    }),
  ]);
}

function renderCategory(cat) {
  return h('div', { class: 'item-fields' }, [
    textField('Name', cat.name, (v) => ((cat.name = v), onChange()), {
      hint: 'A single space (" ") is a valid dummy name when there is no real grouping.',
    }),
    colorField('Color (optional)', cat.color, (v) => ((cat.color = v || undefined), onChange())),
    listSection({
      title: 'Activities',
      items: (cat.activities ||= []),
      itemLabel: 'activity',
      createItem: createBlankActivity,
      onChange,
      renderItem: (activity) => renderActivity(activity, { requireColor: true }),
      getSummary: activitySummary,
      defaultCollapsed: true,
    }),
  ]);
}

function activitySummary(activity) {
  const childCount = activity.childItems?.length || 0;
  return `${activity.name || '(unnamed activity)'}${childCount ? ` — ${childCount} child items` : ''}`;
}

function renderActivity(activity, { requireColor }) {
  return h('div', { class: 'item-fields' }, [
    textField('Name', activity.name, (v) => ((activity.name = v), onChange())),
    colorField(
      requireColor ? 'Color' : 'Color (optional)',
      activity.color,
      (v) => ((activity.color = v || (requireColor ? '' : undefined)), onChange())
    ),
    numberField('Code (optional)', activity.code, (v) => ((activity.code = v), onChange()), {
      hint: 'Integer. Not required to be unique across sibling activities.',
    }),
    h('div', { class: 'field-group' }, [
      h('p', { class: 'hint' }, 'label / short / vshort must all be present together, or all omitted.'),
      textField('Label (optional)', activity.label, (v) => ((activity.label = v || undefined), onChange())),
      textField('Short (optional)', activity.short, (v) => ((activity.short = v || undefined), onChange())),
      textField('Vshort (optional)', activity.vshort, (v) => ((activity.vshort = v || undefined), onChange())),
    ]),
    textField('Examples (optional)', activity.examples, (v) => ((activity.examples = v || undefined), onChange())),
    listSection({
      title: 'Child items',
      items: (activity.childItems ||= []),
      itemLabel: 'child item',
      createItem: createBlankChildItem,
      onChange,
      renderItem: (child) => renderActivity(child, { requireColor: false }),
      getSummary: activitySummary,
      defaultCollapsed: true,
    }),
    renderSubselection(activity),
  ]);
}

function renderSubselection(activity) {
  const hasSubselection = !!activity.subselection;
  const container = h('div', { class: 'field-group' });

  const toggle = checkboxField('Has subselection questions', hasSubselection, (checked) => {
    activity.subselection = checked ? { questions: [[]] } : undefined;
    onChange();
    rerenderInPlace();
  });
  container.append(toggle);

  if (activity.subselection) {
    container.append(
      listSection({
        title: 'Question groups',
        items: activity.subselection.questions,
        itemLabel: 'group',
        createItem: () => [],
        onChange,
        renderItem: (group) => renderQuestionGroup(activity.subselection.questions, group),
        getSummary: (group) => (group.length ? group.join(', ') : '(empty group)'),
      })
    );
  }

  function rerenderInPlace() {
    const replacement = renderSubselection(activity);
    container.replaceWith(replacement);
  }

  return container;
}

function renderQuestionGroup(questions, group) {
  const input = h('input', { type: 'text', value: group.join(', ') });
  input.addEventListener('input', () => {
    // Mutate `group` in place rather than replacing questions[i] - listSection's
    // up/down/remove controls find this item via questions.indexOf(group), which
    // breaks the moment the array reference is swapped out for a new one.
    const parsed = input.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    group.length = 0;
    group.push(...parsed);
    onChange();
  });
  return h('label', { class: 'field' }, [h('span', { class: 'field-label' }, 'Questions (comma-separated)'), input]);
}

// ---- File open/save ----

async function openFile() {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      });
      const file = await handle.getFile();
      loadConfigFromText(await file.text());
      state.fileHandle = handle;
      return;
    } catch (err) {
      if (err.name !== 'AbortError') alert(`Could not open file: ${err.message}`);
      return;
    }
  }
  fileInput.click();
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;
  loadConfigFromText(await file.text());
  fileInput.value = '';
});

function loadConfigFromText(text) {
  try {
    state.config = JSON.parse(text);
  } catch (err) {
    alert(`That file isn't valid JSON: ${err.message}`);
    return;
  }
  state.fileHandle = null;
  render();
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function saveFile() {
  if (dayRestrictionIsInvalid()) {
    alert(DAY_RESTRICTION_BLOCKED);
    return;
  }
  const text = `${JSON.stringify(state.config, null, 2)}\n`;

  if (state.fileHandle) {
    try {
      const writable = await state.fileHandle.createWritable();
      await writable.write(text);
      await writable.close();
      return;
    } catch {
      // fall through to save-as / download below
    }
  }

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: 'config.json',
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      state.fileHandle = handle;
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }

  downloadText(text, 'config.json');
}

document.getElementById('open-btn').addEventListener('click', openFile);
document.getElementById('save-btn').addEventListener('click', saveFile);
document.getElementById('new-btn').addEventListener('click', () => {
  if (!confirm('Start a new blank config? Unsaved changes will be lost.')) return;
  state.config = createBlankConfig();
  state.fileHandle = null;
  render();
});
document.getElementById('undo-btn').addEventListener('click', undo);
document.getElementById('redo-btn').addEventListener('click', redo);

// Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z, but only when focus isn't in a field - a
// field's own native undo (e.g. mid-edit text) should win over ours there.
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  }
});

// ---- Deploy ----
// Triggers workflow_dispatch on ELiDDI's own deploy.yml via the GitHub REST
// API, passing the current in-editor config as the `data` input - the same
// call the old static config.js + button made, just sourced from live state
// instead of a hand-copied file.

function setDeployStatus(text, kind) {
  const statusEl = document.getElementById('deploy-status');
  statusEl.textContent = text;
  statusEl.className = `deploy-status${kind ? ` ${kind}` : ''}`;
}

async function deployToELiDDI() {
  const token = document.getElementById('deploy-token').value.trim();
  if (!token) {
    setDeployStatus('Enter a GitHub personal access token first.', 'invalid');
    return;
  }

  if (dayRestrictionIsInvalid()) {
    setDeployStatus(DAY_RESTRICTION_BLOCKED, 'invalid');
    return;
  }

  // GitHub refuses a dispatch this big, so say so before asking anything else
  const researcherEmail = document.getElementById('researcher-email').value.trim();
  const sizeProblem = dispatchProblem(state.config, researcherEmail);
  if (sizeProblem) {
    setDeployStatus(sizeProblem, 'invalid');
    return;
  }

  if (isServerAccountsOn(state.config) && !confirm(`${ACCOUNTS_DEPLOY_WARNING}\n\nDeploy anyway?`)) return;

  const errors = currentValidationErrors();
  if (errors.length > 0) {
    const proceed = confirm(
      `This config has ${errors.length} validation issue${errors.length === 1 ? '' : 's'}. Deploy anyway?`
    );
    if (!proceed) return;
  }

  setDeployStatus('Dispatching…');
  const dispatchUrl = `https://api.github.com/repos/${ELIDDI_OWNER}/${ELIDDI_REPO}/actions/workflows/deploy.yml/dispatches`;

  try {
    const res = await fetch(dispatchUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ref: 'main',
        inputs: { data: JSON.stringify(state.config), researcher_email: researcherEmail },
      }),
    });

    if (res.status === 204) {
      setDeployStatus(
        `Deploy triggered (${new Date().toLocaleTimeString()}) - check the ELiDDI repo's Actions tab for progress.`,
        'valid'
      );
    } else {
      const body = await res.text();
      setDeployStatus(`GitHub API returned ${res.status}: ${body}`, 'invalid');
    }
  } catch (err) {
    setDeployStatus(`Request failed: ${err.message}`, 'invalid');
  }
}

document.getElementById('deploy-btn').addEventListener('click', deployToELiDDI);
// the email is part of what GitHub counts
document.getElementById('researcher-email').addEventListener('input', () => {
  updateDispatchSize();
  updateLogoRoom();
});

// ---- Boot ----

function render({ skipHistory = false } = {}) {
  renderTabs();
  renderActivePanel();
  updateValidation();
  updateJsonPreview();
  if (skipHistory) {
    updateUndoRedoButtons();
  } else {
    resetHistory();
  }
}

async function boot() {
  // fetch() of a local file fails under file:// in Chromium-based browsers -
  // that's expected, not a bug; the editor still works for editing/exporting
  // and the Deploy button still works too, just without live schema
  // validation until served over http (GitHub Pages always is).
  try {
    const schemaResp = await fetch(SCHEMA_URL);
    if (schemaResp.ok) state.schema = await schemaResp.json();
  } catch {
    // handled by the banner below
  }

  if (!state.schema) {
    schemaBannerEl.hidden = false;
  }

  try {
    const configResp = await fetch('./config.json');
    if (configResp.ok) state.config = await configResp.json();
  } catch {
    // starting from a blank config is fine
  }

  render();
}

boot();

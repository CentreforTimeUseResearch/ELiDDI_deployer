# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

A single-page app (no dependencies, no build step; the pure modules `htmlWarnings.js`, `validationRules.js`, `serverAccounts.js`, `questionnaire.js`, `loginBranding.js`, `dayRestriction.js`, `diaryDays.js`, `htmlFallback.js` and `validator.js` have `node --test` tests) for researchers to create and edit an ELiDDI
`config.json` and deploy it - by triggering a `workflow_dispatch` on the `deploy.yml` workflow of the
[ELiDDI](https://github.com/CentreforTimeUseResearch/ELiDDI) repository via the GitHub REST API, sending it the
edited config as a JSON payload.

## Architecture

- `config.json` — the current/last-used ELiDDI config (general settings, `day_boundary`, onboarding `instructions`,
  and the `timeline` of activity categories/activities/`childItems`). Fetched on load as the editor's starting
  document; otherwise just data, not read by any build step (this repo has none).
- `index.html` — page markup: tabs (General/Onboarding/Timeline/Validation), a validation/JSON-preview side panel, and the
  Deploy panel (GitHub PAT input + "Deploy ELiDDI" button).
- `app.js` — all app logic: tab rendering, undo/redo, file open/save (File System Access API with a download/file-
  picker fallback), and `deployToELiDDI()` wired to the Deploy button.
- `dom.js` — a tiny hyperscript-style DOM helper (`h()`) plus field builders and a generic add/remove/reorder/
  collapse list editor (`listSection`) used for every repeatable structure (dimensions, categories, activities,
  child items, onboarding steps, subselection question groups).
- `model.js` — factories for blank dimensions/categories/activities/etc.
- `htmlWarnings.js` — advisory (non-blocking) warnings for onboarding step `text`, which ELiDDI renders as unescaped HTML on purpose: flags `<script`, inline `on*=` handlers and `javascript:` URLs. Shown under the validation results; `title` is escaped by ELiDDI, so it is never checked. Tested by `htmlWarnings.test.mjs` - run `node --test` (built into Node, nothing to install).
- `validationRules.js` — the four pre-made validation rules ELiDDI ships (id, name, description), and pure helpers to read and set how strictly each is applied: `config.validation` maps a rule id to `off`, `soft` or `hard`, and a rule missing from it is Off. Setting a level writes all four ids and throws for an unknown rule or level. Backs the Validation tab; a new blank config starts with every rule Off. Tested by `validationRules.test.mjs` (`node --test`). The ids and the `validation` shape are defined by ELiDDI's config schema and `src/validation/`, so a new ELiDDI rule needs adding here too.
- `serverAccounts.js` — the server-accounts settings, `general.server_accounts` (boolean, absent = off) and `general.backend_url` (required when on; the schema enforces it): `isServerAccountsOn`, `setServerAccounts` (turning it off keeps the typed URL), `collectAccountsWarnings` (advisory: an `http://` or localhost backend, and the HTML fallback and submit URL being ignored with accounts) and the `ACCOUNTS_DEPLOY_WARNING` text. Backs the General tab's *Server accounts* box and the warning beside the Deploy button; with accounts on the deploy also asks for confirmation. Tested by `serverAccounts.test.mjs` (`node --test`). Defined by ELiDDI's config schema and `docs/adr/0007-server-sync-model.md`.
- `dayRestriction.js` — the day-restriction settings, `general.day_restriction` (ELiDDI epic #294): `mode` `any` | `fixed` | `weekday_weekend`, `fixed_days` (exactly 2 distinct dates, fixed only), `window_hours` (multiple of 24, default 48) and `cutoff_date` (weekday_weekend only). `setDayRestrictionMode` keeps only what the mode allows and removes the block for `any`, so older configs are unchanged; `collectDayRestrictionProblems` adds what the schema cannot say (a date must be a real day); `collectDayRestrictionWarnings` is advisory (the HTML fallback is ignored). Backs the General tab's *Day restriction* box; an invalid restriction blocks Save and Deploy rather than asking. Tested by `dayRestriction.test.mjs` (`node --test`), which also checks its verdicts against the real ELiDDI schema when `../ELiDDI` is next door.
- `diaryDays.js` — how many days the study collects and where a Respondent goes after each submitted day (ELiDDI epic #528, ADR 0013): `general.diary_days` (whole number >= 1, absent = 2; a count only) and `general.redirect_after_day` (`thank_you_page` | `url` | `questionnaire`, absent = the Primary redirect URL exactly as before). `getDiaryDays` shows what the study will use (an empty setting reads as 2); `setDiaryDays` removes the key when emptied or set to 2 and writes any other number as typed, even one the schema refuses; `setRedirectAfterDay` removes it for the "as before" choice and throws for an unknown one; `redirectAfterDayOptions` offers the questionnaire only when the study has a Questionnaire URL and server accounts (or it is already chosen); `collectDiaryDaysWarnings` is advisory (days other than 2 with a fixed or weekday_weekend restriction, `url` with an empty Primary redirect URL, the questionnaire with none, and the Primary redirect URL not being used with the thank-you page; the live schema reports the invalid ones as errors too). Backs the General tab's *Days and what happens after each* box. Tested by `diaryDays.test.mjs` (`node --test`), which also checks its verdicts against the real ELiDDI schema when `../ELiDDI` is next door.
- `questionnaire.js` — the study's questionnaire, `general.questionnaire.url` (ELiDDI ADR 0012, #352): `getQuestionnaireUrl`, `setQuestionnaireUrl` (trims; an empty value removes `general.questionnaire` so a study without one is unchanged) and `collectQuestionnaireWarnings` (advisory: server accounts off or missing, `backend_url` missing, an `http://` or localhost address; the schema reports the first two as errors too). Backs the General tab's *Questionnaire URL* box under *Server accounts*. Tested by `questionnaire.test.mjs` (`node --test`), which also checks its verdicts against the real ELiDDI schema when `../ELiDDI` is next door.
- `loginBranding.js` — the login screen's branding, `general.login` (ELiDDI #358/#359): `welcome_text`, `logo` (an image data URL or an `https://` address) and `logo_alt` (required with a logo). Getters and setters that remove a key when emptied (and the whole block when nothing is left), plus everything about the size limit: GitHub rejects a `workflow_dispatch` whose serialised inputs exceed 65,535 characters in all (tested: 65,524 accepted, 65,525 rejected), so `dispatchSize`/`dispatchSummary`/`dispatchProblem` count what GitHub counts (the config is serialised twice, so quotes cost extra), `logoBudget` says how long a logo's data URL may be (the schema's 12,000 cap, or less for a big config), and `chooseLogoEncoding` picks how to shrink a raster logo (largest size first; PNG if it fits, else the smallest of WebP/JPEG; an upload already inside 200 × 120 and the budget is kept untouched). Also the SVG helpers (`svgProblem` refuses scripts, `minifySvg`, `svgToDataUrl`) and `collectLoginWarnings` (advisory). Backs the General tab's *Login screen* box and the size line beside the Deploy button; Deploy is blocked when the config is over the limit. Tested by `loginBranding.test.mjs` (`node --test`), which also checks the real ELiDDI schema when `../ELiDDI` is next door.
- `logoFile.js` — browser-only: reads the picked file, draws it onto a canvas and calls `chooseLogoEncoding`; for an SVG, checks, minifies and encodes it. Not unit-tested (it needs a canvas); the decisions it makes are in `loginBranding.js`.
- `htmlFallback.js` — the HTML fallback, `general.accessibility.generateHtmlFallback` (ELiDDI#247, ADR 0010): the no-JS diary is served by the study's ELiDDI backend and the page only links to it, so an explicit true needs `general.backend_url` (ELiDDI's schema says so). `setHtmlFallback` writes the flag and an empty URL to fill in; `needsBackendUrl` (fallback or server accounts) decides whether the General tab shows the Backend URL, in its own *Backend* box above *Server accounts*; `collectHtmlFallbackWarnings` is advisory (a localhost backend). The missing-URL error itself comes from the live schema. Tested by `htmlFallback.test.mjs` (`node --test`), which also checks the real ELiDDI schema when `../ELiDDI` is next door.
- `validator.js` — a small draft-07 JSON Schema subset, covering only the keywords the real schema uses (not a
  general-purpose engine; includes `not`, `anyOf`, `additionalProperties: false`, `maxItems`, `maxLength`, `oneOf`, `uniqueItems`, `minimum`, `multipleOf`, and `allOf` no longer stops a node's own keywords). It handles `if`/`then`/`else` and `const`, which the schema uses to require `backend_url` when `server_accounts` is true; tested by `validator.test.mjs`.

### Schema validation - fetched live, not duplicated

`app.js` fetches the schema from `https://raw.githubusercontent.com/CentreforTimeUseResearch/ELiDDI/main/config/config.schema.json`
at load time rather than keeping a local copy. This repo used to hold its own hand-maintained JS copy of the config
shape (the old `config.js`, a `const config = {...}` literal); that could silently drift from what ELiDDI's own
build/tests actually validate against. Fetching live means there is exactly one source of truth for the schema, in
the ELiDDI repo. If that URL/path ever moves, update `SCHEMA_URL` in `app.js`.

### Deploy flow

`deployToELiDDI()` (in `app.js`) reads a GitHub PAT from the `#deploy-token` input (entered at runtime, never
stored), validates the current config against the fetched schema (confirming with the user before proceeding if
there are issues, not hard-blocking), then POSTs to
`https://api.github.com/repos/CentreforTimeUseResearch/ELiDDI/actions/workflows/deploy.yml/dispatches` with
`{ ref: "main", inputs: { data: JSON.stringify(state.config), researcher_email: researcherEmail } }` - the editor's
live in-memory state, not a file on disk. `researcher_email` comes from the optional `#researcher-email` field and is
sent as `''` when left blank; ELiDDI's `deploy.yml` only sends a completion email when it's non-empty. A status line
under the button reports the dispatch result (204 = triggered; anything else shows the GitHub API's response body).

Note there are two distinct `deploy.yml` workflows in play: this repo's own `.github/workflows/deploy.yml` (below)
deploys *this app* to GitHub Pages, while the `deploy.yml` targeted by the fetch call above lives in the separate
ELiDDI repo and is what actually publishes a configured diary study.

## Why this stays a separate repo from ELiDDI

GitHub Pages gives one live site per repository. This app's Pages site is the config/deploy tool; ELiDDI's Pages
site is the live diary study a researcher just configured. Merging them into one repo would mean losing one of
those two independently-addressable sites, so they're kept separate - the two are linked at runtime (the schema
fetch and the dispatch call above), not through shared source or a shared build.

## Deployment

Pushes to `main` automatically deploy this app via `.github/workflows/deploy.yml` (GitHub Pages). There is no build
step - the repo contents are served directly.

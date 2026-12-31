# ELiDDI_deployer

A single-page app for researchers to create and edit an ELiDDI `config.json` and deploy it straight to a live
[ELiDDI](https://github.com/CentreforTimeUseResearch/ELiDDI) diary study, via GitHub Pages.

## Using it

Open the deployed site (or `index.html` via a local server - see below), edit the config in the General/Onboarding/
Timeline tabs, check the Validation panel is green, then enter a GitHub personal access token with `actions:write`
on the ELiDDI repo and click **Deploy ELiDDI**. That triggers ELiDDI's own deploy workflow with your config, which
publishes it to ELiDDI's GitHub Pages site.

The token is entered at runtime and used only for that one request - it is never stored or sent anywhere else.

### Server accounts

The General tab's **Day restriction** box limits which days a Respondent can fill in (`general.day_restriction`): one weekday and one weekend day within a window (with an optional last day), or two fixed dates. "No limit" writes nothing, so existing configs are unchanged. Any limit turns the no-JavaScript HTML form off. An invalid combination (missing, repeated or impossible dates, a window that is not a multiple of 24) is listed under Validation and stops Save and Deploy.

The General tab's **Days and what happens after each** box sets how many days you collect from each Respondent (`general.diary_days`, empty or 2 is the default: a count only, it does not choose which days can be filled in, and a fixed or weekday and weekend day restriction is always two days) and where a Respondent goes after each submitted day (`general.redirect_after_day`): the Primary redirect URL as before, the diary's own thank-you page ("you have completed 1 of 5 days", with a way back while days remain), the Primary redirect URL with a link back to the diary added as `?return=`, or the study's questionnaire (offered once there is a Questionnaire URL and server accounts; the Respondent arrives already logged in). Nothing is written at the defaults, so an existing config is unchanged.

The General tab's **Server accounts** box turns on login and cross-device sync for the study (`general.server_accounts` and `general.backend_url`). Deploying only publishes the diary: you must have a correctly configured ELiDDI backend at that address ([ELiDDI_backend](https://github.com/CentreforTimeUseResearch/ELiDDI_backend)), which the deployer neither sets up nor checks. With the box on, a notice beside the Deploy button says so and Deploy asks you to confirm.

The **Questionnaire URL** box under it (`general.questionnaire.url`) is for a study with a questionnaire, the separate [ELiDDI_questionnaire](https://github.com/CentreforTimeUseResearch/ELiDDI_questionnaire) app that shares the backend and the login with the diary ([ADR 0012](https://github.com/CentreforTimeUseResearch/ELiDDI/blob/main/docs/adr/0012-questionnaire-is-a-separate-app-sharing-the-backend.md)). Enter its public address as it should be written; leaving the box empty removes the setting, so a study without a questionnaire is unchanged. It needs **server accounts** and a **Backend URL**: without them the schema check fails and a warning under Validation says which is missing (it also warns about an `http://` or localhost address). The questionnaire's own settings, and the backend's `ELIDDI_CORS_ORIGINS`, are not set here: see the ELiDDI_questionnaire README.

### Login screen: welcome text and logo

The General tab's **Login screen** box (`general.login`) puts a welcome text and a project logo on the diary's login screen, so Respondents can see whose study it is. It only matters when **server accounts** are on (a warning says so otherwise). Leave it empty and nothing is written, so existing configs are unchanged.

- **Welcome text**: plain text, up to 600 characters. Addresses and formatting in it are shown as typed, never interpreted.
- **Logo**: pick a PNG, JPEG, WebP or SVG file. The logo is stored inside the config as a base64 data URL, so it travels with the deploy and needs no hosting. A picture larger than 200 × 120 is shrunk to fit, and made smaller still (PNG first, then WebP or JPEG) if it would not fit; an image already small enough is kept as it is. An SVG is not resized: it is minified and must fit as it is (an SVG with a script in it is refused).
- **Or a logo hosted at an https:// address**, for an image too big to upload. Every Respondent's browser then contacts that website when the login screen opens, and the logo disappears if the image is moved. Typing an address replaces an uploaded logo, and choosing a file replaces an address.
- **Logo description (alt text)** is required with a logo; it is what a screen reader says.

**Why the size is limited.** The whole config is sent to GitHub as one input of a `workflow_dispatch`, and GitHub refuses a dispatch whose inputs together exceed 65,535 characters (tested: 65,524 accepted, 65,525 rejected). A standard config already uses about 51,000, which leaves room for a logo of roughly 9 KB. The line above the Deploy button shows how much is left (the email address counts too), warns when it is nearly used, and Deploy refuses to send a config that is over. The upload picks the biggest picture that fits what is left.

### Link to a no-JavaScript version

The General tab's **Link to a no-JavaScript version** box (`general.accessibility.generateHtmlFallback`) adds a link, on the diary page, to a simpler version for Respondents who cannot use JavaScript. That version is served by your ELiDDI backend, so ticking the box shows the **Backend URL** box and the schema check requires it; with no backend there is no no-JavaScript version. The link is left out when server accounts or a day restriction is on.

## Running it locally

Live schema validation needs the page served over HTTP (`fetch()` of a local file, and of the schema from GitHub,
is blocked under `file://`). From this repo's root:

```bash
npx serve .
```

Without a server the editor still works for editing, exporting, and deploying - a banner explains what's missing.

## No build step

This is intentionally a vanilla HTML/CSS/JS app with no dependencies and no build tooling - see `CLAUDE.md` for the
full architecture.

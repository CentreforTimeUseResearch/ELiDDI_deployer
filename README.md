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

The General tab's **Server accounts** box turns on login and cross-device sync for the study (`general.server_accounts` and `general.backend_url`). Deploying only publishes the diary: you must have a correctly configured ELiDDI backend at that address ([ELiDDI_backend](https://github.com/CentreforTimeUseResearch/ELiDDI_backend)), which the deployer neither sets up nor checks. With the box on, a notice beside the Deploy button says so and Deploy asks you to confirm.

The **Questionnaire URL** box under it (`general.questionnaire.url`) is for a study with a questionnaire, the separate [ELiDDI_questionnaire](https://github.com/CentreforTimeUseResearch/ELiDDI_questionnaire) app that shares the backend and the login with the diary ([ADR 0012](https://github.com/CentreforTimeUseResearch/ELiDDI/blob/main/docs/adr/0012-questionnaire-is-a-separate-app-sharing-the-backend.md)). Enter its public address as it should be written; leaving the box empty removes the setting, so a study without a questionnaire is unchanged. It needs **server accounts** and a **Backend URL**: without them the schema check fails and a warning under Validation says which is missing (it also warns about an `http://` or localhost address). The questionnaire's own settings, and the backend's `ELIDDI_CORS_ORIGINS`, are not set here: see the ELiDDI_questionnaire README.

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

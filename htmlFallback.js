// The HTML fallback (ELiDDI#247, ADR 0010): general.accessibility.generateHtmlFallback.
// The no-JS diary is served by the study's ELiDDI backend, and the front end only
// shows a link to it, so an explicit true needs general.backend_url (ELiDDI's
// schema says so, ELiDDI#333). Pure helpers for the General tab; tested by
// htmlFallback.test.mjs (node --test).
import { isServerAccountsOn } from './serverAccounts.js';

export function isHtmlFallbackOn(config) {
  return config?.general?.accessibility?.generateHtmlFallback === true;
}

// Turns the setting on or off on `general`. Turning it on makes sure there is a
// backend_url to fill in; turning it off keeps whatever URL was typed (ELiDDI
// ignores backend_url unless something needs it).
export function setHtmlFallback(general, on) {
  general.accessibility = general.accessibility ?? {};
  general.accessibility.generateHtmlFallback = Boolean(on);
  if (on && typeof general.backend_url !== 'string') {
    general.backend_url = '';
  }
}

// Does the General tab need to show the Backend URL box? Server accounts
// or the HTML fallback need one.
export function needsBackendUrl(config) {
  return isServerAccountsOn(config) || isHtmlFallbackOn(config);
}

// Advisory only; a missing backend_url is an error, reported by the schema check.
// Shaped like the validator's errors: { path, message }.
export function collectHtmlFallbackWarnings(config) {
  if (!isHtmlFallbackOn(config)) return [];
  const url = typeof config.general.backend_url === 'string' ? config.general.backend_url.trim() : '';
  if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(url) && !isServerAccountsOn(config)) {
    return [
      {
        path: '/general/backend_url',
        message:
          'points at this computer, so the link to the no-JS diary will only work for you. Use the backend’s public address for a real study.',
      },
    ];
  }
  return [];
}

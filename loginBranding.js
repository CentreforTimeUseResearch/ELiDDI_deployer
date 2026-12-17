// The login screen's branding (ELiDDI #358 and #359): a welcome text and a logo,
// all under config.general.login, defined by ELiDDI's config schema:
//   welcome_text  plain text, 1-600 characters
//   logo          an image data URL (png, jpeg, webp or svg, base64, at most
//                 12,000 characters) or an https:// address
//   logo_alt      alternative text, required when logo is set
// Pure helpers for the General tab, tested by loginBranding.test.mjs
// (node --test). The browser-only part (reading an image file and drawing it
// onto a canvas) is in logoFile.js; the choices it makes are here so they can
// be tested.
//
// Why the size matters: the whole config is sent as one input of a GitHub
// workflow_dispatch, and GitHub rejects the dispatch when the serialised inputs
// exceed 65,535 characters in all (tested: 65,524 characters accepted for one
// input, 65,525 rejected). The default config already uses about 51,000.

export const DISPATCH_LIMIT = 65535;
// below this much room left, say so before the next change tips it over
export const DISPATCH_WARN_BELOW = 2000;
export const LOGO_MAX_DATA_URL = 12000;
export const LOGO_MAX_URL = 2000;
export const WELCOME_MAX = 600;
export const ALT_MAX = 200;

// the largest a logo is drawn at, and the sizes tried when it has to shrink
export const LOGO_BOX = { width: 200, height: 120 };
export const LOGO_SCALES = [1, 0.8, 0.6, 0.45, 0.3, 0.2];
export const LOGO_FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

// PNG is tried first (sharp edges, keeps transparency); the lossy ones only
// when it is too big. JPEG has no transparency, so it is drawn on white.
export const LOGO_ENCODINGS = [
  { mime: 'image/png' },
  { mime: 'image/webp', quality: 0.9 },
  { mime: 'image/webp', quality: 0.75 },
  { mime: 'image/webp', quality: 0.6 },
  { mime: 'image/jpeg', quality: 0.8, flatten: true },
];

const general = (config) => config?.general ?? {};
const text = (value) => (typeof value === 'string' ? value : '');

// -> { welcomeText, logo, logoAlt }, each '' when not set
export function getLogin(config) {
  const login = general(config).login;
  return {
    welcomeText: text(login?.welcome_text),
    logo: text(login?.logo),
    logoAlt: text(login?.logo_alt),
  };
}

// where the logo comes from: 'none', 'upload' (a data URL) or 'url'
export function getLogoSource(config) {
  const { logo } = getLogin(config);
  if (logo === '') return 'none';
  return logo.startsWith('data:') ? 'upload' : 'url';
}

// Each setter writes one key, or removes it when emptied, and removes the whole
// login block when nothing is left, so a study without branding is exactly as before.
function setKey(generalObj, key, value) {
  const login = generalObj.login && typeof generalObj.login === 'object' ? generalObj.login : {};
  if (value === '') {
    delete login[key];
  } else {
    login[key] = value;
  }
  if (Object.keys(login).length === 0) {
    delete generalObj.login;
  } else {
    generalObj.login = login;
  }
}

// kept as typed (a blank one is removed): it is plain text, shown with textContent
export function setWelcomeText(generalObj, value) {
  setKey(generalObj, 'welcome_text', text(value).trim() === '' ? '' : value);
}

export function setLogoAlt(generalObj, value) {
  setKey(generalObj, 'logo_alt', text(value).trim() === '' ? '' : value.trim());
}

// an image data URL or an https:// address; empty removes the logo (the alt text stays)
export function setLogo(generalObj, value) {
  setKey(generalObj, 'logo', text(value).trim());
}

// ---- the dispatch size ----

// How many characters GitHub counts for this config: the config is serialised
// into a string, which goes into the inputs object, which is serialised again
// (so every quote in the config costs two characters).
export function dispatchSize(config, email = '') {
  return JSON.stringify({ data: JSON.stringify(config), researcher_email: email }).length;
}

// -> { used, limit, left, level: 'ok' | 'near' | 'over', text }
export function dispatchSummary(config, email = '') {
  const used = dispatchSize(config, email);
  const left = DISPATCH_LIMIT - used;
  const level = left < 0 ? 'over' : left < DISPATCH_WARN_BELOW ? 'near' : 'ok';
  const nf = (n) => n.toLocaleString('en-GB');
  const summary = `Size of this deploy: ${nf(used)} of ${nf(DISPATCH_LIMIT)} characters GitHub allows`;
  const detail =
    level === 'over'
      ? `${nf(-left)} over: GitHub will refuse it, so shorten the config or use a smaller logo`
      : `${nf(left)} left`;
  return { used, limit: DISPATCH_LIMIT, left, level, text: `${summary} (${detail})` };
}

// a message when the deploy cannot go, otherwise null
export function dispatchProblem(config, email = '') {
  const summary = dispatchSummary(config, email);
  return summary.level === 'over'
    ? `${summary.text}. Nothing was sent.`
    : null;
}

// How long a logo's data URL may be for this config: the schema's cap, or less
// when the rest of the config leaves less room. Reserves room for a full-length
// alt text, which is required with a logo, and counts the welcome text typed so far.
export function logoBudget(config, email = '') {
  const probe = JSON.parse(JSON.stringify(config ?? { general: {} }));
  probe.general = probe.general ?? {};
  const login = probe.general.login && typeof probe.general.login === 'object' ? probe.general.login : {};
  login.logo = '';
  login.logo_alt = 'a'.repeat(Math.max(text(login.logo_alt).length, ALT_MAX));
  probe.general.login = login;
  return Math.max(0, Math.min(LOGO_MAX_DATA_URL, DISPATCH_LIMIT - dispatchSize(probe, email)));
}

// roughly how big an image file fits a data URL of this many characters
// (base64 is 4 characters per 3 bytes, after a prefix of about 25)
export function logoFileBytes(maxLength) {
  return Math.max(0, Math.floor(((maxLength - 25) * 3) / 4));
}

// ---- warnings ----

// Advisory only, shaped like the validator's errors: { path, message }. The
// schema reports the bad shapes in its own words; this says what to do.
export function collectLoginWarnings(config, email = '') {
  const login = general(config).login;
  const warnings = [];
  const { logo } = getLogin(config);

  if (login && general(config).server_accounts !== true) {
    warnings.push({
      path: '/general/login',
      message:
        'is only shown on the login screen, which exists when server accounts are on. Tick "Respondents log in to a backend (server accounts)".',
    });
  }
  if (logo !== '' && !logo.startsWith('data:') && !/^https:\/\//i.test(logo)) {
    warnings.push({
      path: '/general/login/logo',
      message:
        'must be an uploaded image or an address starting with https://. An http:// image would be blocked by the browser on an https diary.',
    });
  }
  if (/^https:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(logo)) {
    warnings.push({
      path: '/general/login/logo',
      message: 'points at this computer, so it will only show for you. Use the logo’s public address, or upload it.',
    });
  }
  const summary = dispatchSummary(config, email);
  if (summary.level !== 'ok') {
    warnings.push({ path: 'deploy size', message: summary.text });
  }
  return warnings;
}

// ---- choosing how to shrink a raster logo (the drawing is in logoFile.js) ----

// -> { width, height } of an image of this size scaled to fit inside the box,
// never enlarged, then multiplied by scale
export function fitWithin(width, height, box = LOGO_BOX, scale = 1) {
  const factor = Math.min(box.width / width, box.height / height, 1) * scale;
  return {
    width: Math.max(1, Math.round(width * factor)),
    height: Math.max(1, Math.round(height * factor)),
  };
}

// Picks the logo to use. Tries the largest size first and only shrinks when
// nothing at that size fits; at each size it takes PNG if that fits, else the
// smallest of the lossy encodings that does.
//   naturalWidth, naturalHeight  the image as uploaded
//   maxLength                    the data URL's character budget
//   encode({ width, height, mime, quality, flatten }) -> a data URL, or a falsy
//                                value when the browser cannot make that type
//   original                     optional { url, mime }: the uploaded file as a data URL,
//                                used untouched when it is already small enough and fits
// -> { url, width, height, mime, unchanged } or null when nothing fits
export function chooseLogoEncoding({ naturalWidth, naturalHeight, maxLength, encode, original }) {
  if (
    original &&
    LOGO_FILE_TYPES.includes(original.mime) &&
    naturalWidth <= LOGO_BOX.width &&
    naturalHeight <= LOGO_BOX.height &&
    original.url.length <= maxLength
  ) {
    return { url: original.url, width: naturalWidth, height: naturalHeight, mime: original.mime, unchanged: true };
  }
  for (const scale of LOGO_SCALES) {
    const { width, height } = fitWithin(naturalWidth, naturalHeight, LOGO_BOX, scale);
    let best = null;
    for (const encoding of LOGO_ENCODINGS) {
      const url = encode({ width, height, ...encoding });
      // a browser that cannot make a type quietly makes PNG instead: skip those
      if (!url || !url.startsWith(`data:${encoding.mime};base64,`) || url.length > maxLength) continue;
      if (encoding.mime === 'image/png') {
        return { url, width, height, mime: encoding.mime, unchanged: false };
      }
      if (!best || url.length < best.url.length) {
        best = { url, width, height, mime: encoding.mime, unchanged: false };
      }
    }
    if (best) return best;
  }
  return null;
}

// ---- SVG ----

// A message when this text cannot be used as a logo, otherwise null. An SVG in an
// <img> cannot run scripts, but a logo that carries any is not one to publish.
export function svgProblem(source) {
  const svg = text(source);
  if (!/<svg[\s>]/i.test(svg)) return 'That file is not an SVG image.';
  if (/<script[\s>]|\son[a-z]+\s*=|javascript:/i.test(svg)) {
    return 'That SVG contains a script or an event handler, so it was not used.';
  }
  return null;
}

// Smaller, same picture: drops the XML header, doctype and comments, and
// whitespace that only separates tags. Adds the namespace an <img> needs.
export function minifySvg(source) {
  let svg = text(source)
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!/<svg[^>]*\sxmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export function svgToDataUrl(svg) {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

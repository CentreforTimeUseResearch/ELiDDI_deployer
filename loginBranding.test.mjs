// run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createBlankConfig } from './model.js';
import { validateConfig } from './validator.js';
import { setServerAccounts } from './serverAccounts.js';
import {
  ALT_MAX,
  DISPATCH_LIMIT,
  LOGO_BOX,
  LOGO_MAX_DATA_URL,
  chooseLogoEncoding,
  collectLoginWarnings,
  dispatchProblem,
  dispatchSize,
  dispatchSummary,
  fitWithin,
  getLogin,
  getLogoSource,
  logoBudget,
  logoFileBytes,
  minifySvg,
  setLogo,
  setLogoAlt,
  setWelcomeText,
  svgProblem,
  svgToDataUrl,
} from './loginBranding.js';

const HTTPS = 'https://example.org/logo.png';
const png = (length) => `data:image/png;base64,${'A'.repeat(length - 'data:image/png;base64,'.length)}`;
const withAccounts = () => {
  const config = createBlankConfig();
  setServerAccounts(config.general, true);
  config.general.backend_url = 'https://diary.example.org';
  return config;
};

// ---- reading and writing ----

test('a new config has no login branding', () => {
  const config = createBlankConfig();
  assert.deepEqual(getLogin(config), { welcomeText: '', logo: '', logoAlt: '' });
  assert.equal(getLogoSource(config), 'none');
  assert.equal('login' in config.general, false);
});

test('values are written under general.login', () => {
  const general = {};
  setWelcomeText(general, 'Welcome to the study.');
  setLogo(general, HTTPS);
  setLogoAlt(general, 'Study logo');
  assert.deepEqual(general, {
    login: { welcome_text: 'Welcome to the study.', logo: HTTPS, logo_alt: 'Study logo' },
  });
});

test('welcome text is kept as typed, alt text and logo lose surrounding spaces', () => {
  const general = {};
  setWelcomeText(general, '  Hello,\nthere  ');
  setLogoAlt(general, '  Logo  ');
  setLogo(general, `  ${HTTPS}  `);
  assert.equal(general.login.welcome_text, '  Hello,\nthere  ');
  assert.equal(general.login.logo_alt, 'Logo');
  assert.equal(general.login.logo, HTTPS);
});

test('emptying every field removes the login block, so the config is as before', () => {
  const general = { backend_url: 'https://a.example' };
  setWelcomeText(general, 'Hi');
  setLogo(general, HTTPS);
  setLogoAlt(general, 'Logo');
  setWelcomeText(general, '   ');
  setLogo(general, '');
  assert.deepEqual(general.login, { logo_alt: 'Logo' });
  setLogoAlt(general, undefined);
  assert.deepEqual(general, { backend_url: 'https://a.example' });
});

test('the source is a data URL (upload) or an address (url)', () => {
  const config = createBlankConfig();
  setLogo(config.general, png(100));
  assert.equal(getLogoSource(config), 'upload');
  setLogo(config.general, HTTPS);
  assert.equal(getLogoSource(config), 'url');
  setLogo(config.general, '');
  assert.equal(getLogoSource(config), 'none');
});

test('the settings survive a JSON round trip', () => {
  const config = createBlankConfig();
  setLogo(config.general, png(500));
  setLogoAlt(config.general, 'Logo');
  assert.deepEqual(getLogin(JSON.parse(JSON.stringify(config))), getLogin(config));
});

// ---- the dispatch size ----

test('the size is what GitHub counts: the serialised inputs', () => {
  const config = createBlankConfig();
  const inputs = JSON.stringify({ data: JSON.stringify(config), researcher_email: 'a@b.org' });
  assert.equal(dispatchSize(config, 'a@b.org'), inputs.length);
  assert.ok(dispatchSize(config, 'a@b.org') > JSON.stringify(config).length);
});

test('quotes cost extra: two characters for each one the config itself uses, four inside a value', () => {
  // a one-key config has 4 structural quotes in its JSON, each doubled when it is serialised again
  const plain = { a: 'b' };
  assert.equal(dispatchSize(plain), JSON.stringify({ data: '{"a":"b"}', researcher_email: '' }).length);
  // a quote typed inside a value becomes \" and then \\\" (4 characters instead of 1)
  assert.equal(dispatchSize({ a: '"' }) - dispatchSize({ a: 'b' }), 3);
});

test('the summary says ok, near and over, with the room left', () => {
  const small = createBlankConfig();
  assert.equal(dispatchSummary(small).level, 'ok');
  assert.equal(dispatchSummary(small).left, DISPATCH_LIMIT - dispatchSize(small));

  const fill = (left) => {
    const config = createBlankConfig();
    config.general.author = '';
    config.general.author = 'x'.repeat(DISPATCH_LIMIT - dispatchSize(config) - left);
    return config;
  };
  assert.equal(dispatchSummary(fill(1500)).level, 'near');
  assert.equal(dispatchSummary(fill(0)).left, 0);
  assert.equal(dispatchSummary(fill(0)).level, 'near');
  const over = dispatchSummary(fill(-5));
  assert.equal(over.level, 'over');
  assert.match(over.text, /5 over/);
});

test('a problem is only reported when the deploy is over the limit', () => {
  const config = createBlankConfig();
  assert.equal(dispatchProblem(config), null);
  config.general.author = 'x'.repeat(DISPATCH_LIMIT);
  assert.match(dispatchProblem(config), /over/);
  assert.match(dispatchProblem(config), /Nothing was sent/);
});

test('the logo budget is the schema cap for a normal config', () => {
  assert.equal(logoBudget(createBlankConfig()), LOGO_MAX_DATA_URL);
  assert.equal(logoBudget(undefined), LOGO_MAX_DATA_URL);
});

test('the logo budget shrinks when the rest of the config leaves less room, and reaches 0', () => {
  const config = createBlankConfig();
  const base = dispatchSize(config);
  config.general.author = 'x'.repeat(DISPATCH_LIMIT - base - 5000);
  const budget = logoBudget(config);
  assert.ok(budget > 3000 && budget < 5000, String(budget));
  config.general.author = 'x'.repeat(DISPATCH_LIMIT);
  assert.equal(logoBudget(config), 0);
});

test('a logo at the budget, with a full-length alt text, still fits', () => {
  const config = createBlankConfig();
  config.general.author = 'x'.repeat(DISPATCH_LIMIT - dispatchSize(config) - 9000);
  const budget = logoBudget(config);
  setLogo(config.general, png(budget));
  setLogoAlt(config.general, 'a'.repeat(ALT_MAX));
  assert.ok(dispatchSize(config) <= DISPATCH_LIMIT, String(dispatchSize(config)));
});

test('a file size converts to about three quarters of the characters', () => {
  assert.equal(logoFileBytes(12000), Math.floor(((12000 - 25) * 3) / 4));
  assert.equal(logoFileBytes(10), 0);
});

// ---- warnings ----

test('no warnings without branding', () => {
  assert.deepEqual(collectLoginWarnings(createBlankConfig()), []);
  assert.deepEqual(collectLoginWarnings(withAccounts()), []);
});

test('no warnings for an https logo with accounts on', () => {
  const config = withAccounts();
  setLogo(config.general, HTTPS);
  setLogoAlt(config.general, 'Logo');
  assert.deepEqual(collectLoginWarnings(config), []);
});

test('warns that the login screen needs server accounts', () => {
  const config = createBlankConfig();
  setWelcomeText(config.general, 'Hi');
  assert.deepEqual(
    collectLoginWarnings(config).map((w) => w.path),
    ['/general/login']
  );
});

test('warns about an http logo and a logo on this computer', () => {
  const config = withAccounts();
  setLogo(config.general, 'http://example.org/logo.png');
  assert.deepEqual(
    collectLoginWarnings(config).map((w) => w.path),
    ['/general/login/logo']
  );
  setLogo(config.general, 'https://localhost:8080/logo.png');
  assert.match(collectLoginWarnings(config)[0].message, /this computer/);
});

test('warns when the deploy is near the limit', () => {
  const config = withAccounts();
  config.general.author = 'x'.repeat(DISPATCH_LIMIT - dispatchSize(config) - 800);
  const warnings = collectLoginWarnings(config);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /800 left/);
});

// ---- shrinking a raster logo ----

test('an image inside the box is not enlarged, a bigger one is shrunk to fit it', () => {
  assert.deepEqual(fitWithin(100, 50), { width: 100, height: 50 });
  assert.deepEqual(fitWithin(400, 100), { width: LOGO_BOX.width, height: 50 });
  assert.deepEqual(fitWithin(100, 400), { width: 30, height: LOGO_BOX.height });
  assert.deepEqual(fitWithin(400, 100, LOGO_BOX, 0.5), { width: 100, height: 25 });
  assert.deepEqual(fitWithin(1, 1000, LOGO_BOX, 0.2), { width: 1, height: 24 });
});

// a fake canvas: the data URL is as long as the area times a per-type weight
const weights = { 'image/png': 0.5, 'image/webp': 0.2, 'image/jpeg': 0.1 };
const fakeEncode =
  (calls = []) =>
  ({ width, height, mime, quality }) => {
    calls.push({ width, height, mime, quality });
    const length = Math.round(width * height * weights[mime] * (quality ?? 1));
    return `data:${mime};base64,${'A'.repeat(length)}`;
  };

test('an upload that already fits the box and the budget is used untouched', () => {
  const original = { url: png(900), mime: 'image/png' };
  const result = chooseLogoEncoding({
    naturalWidth: 150,
    naturalHeight: 80,
    maxLength: 1000,
    encode: () => assert.fail('should not draw'),
    original,
  });
  assert.deepEqual(result, { url: original.url, width: 150, height: 80, mime: 'image/png', unchanged: true });
});

test('a big upload is shrunk to the box and kept as PNG when that fits', () => {
  const result = chooseLogoEncoding({
    naturalWidth: 1000,
    naturalHeight: 500,
    maxLength: 12000,
    encode: fakeEncode(),
    original: { url: png(50000), mime: 'image/png' },
  });
  assert.equal(result.mime, 'image/png');
  assert.equal(result.width, 200);
  assert.equal(result.height, 100);
  assert.equal(result.unchanged, false);
  assert.ok(result.url.length <= 12000);
});

test('when PNG is too big at a size, the smallest lossy encoding that fits is used, before shrinking', () => {
  // 200 x 100 = 20000 area: png 10000 fits 9000? no. webp 0.9 -> 3600, 0.75 -> 3000, 0.6 -> 2400, jpeg 0.8 -> 1600
  const calls = [];
  const result = chooseLogoEncoding({
    naturalWidth: 200,
    naturalHeight: 100,
    maxLength: 9000 - 1,
    encode: fakeEncode(calls),
  });
  assert.equal(result.width, 200);
  assert.equal(result.mime, 'image/jpeg');
  assert.ok(calls.every((c) => c.width === 200));
});

test('when no encoding fits, it shrinks and tries again', () => {
  const calls = [];
  const result = chooseLogoEncoding({
    naturalWidth: 200,
    naturalHeight: 100,
    maxLength: 1500,
    encode: fakeEncode(calls),
  });
  assert.ok(result.width < 200);
  assert.ok(result.url.length <= 1500);
  assert.ok(new Set(calls.map((c) => c.width)).size > 1);
});

test('it gives up with null when even the smallest size does not fit', () => {
  assert.equal(
    chooseLogoEncoding({ naturalWidth: 200, naturalHeight: 100, maxLength: 20, encode: fakeEncode() }),
    null
  );
});

test('an encoding the browser cannot make (it returns PNG instead) is skipped', () => {
  const stubborn = ({ width, height }) => `data:image/png;base64,${'A'.repeat(Math.round(width * height * 0.5))}`;
  const result = chooseLogoEncoding({ naturalWidth: 200, naturalHeight: 100, maxLength: 12000, encode: stubborn });
  // PNG at 200 x 100 is 10000 characters, which fits
  assert.equal(result.mime, 'image/png');
  const tooBig = chooseLogoEncoding({ naturalWidth: 200, naturalHeight: 100, maxLength: 9000, encode: stubborn });
  assert.ok(tooBig.width < 200);
  assert.equal(tooBig.mime, 'image/png');
});

// ---- SVG ----

test('an SVG with a script or an event handler is refused, a plain one is not', () => {
  assert.equal(svgProblem('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'), null);
  assert.match(svgProblem('<html></html>'), /not an SVG/);
  assert.match(svgProblem('<svg><script>alert(1)</script></svg>'), /script/);
  assert.match(svgProblem('<svg onload="alert(1)"></svg>'), /script/);
  assert.match(svgProblem('<svg><a href="javascript:alert(1)"/></svg>'), /script/);
  assert.match(svgProblem(undefined), /not an SVG/);
});

test('minifying drops the header, comments and the space between tags, and adds the namespace', () => {
  const source = `<?xml version="1.0"?>
<!-- made by hand -->
<svg width="10" height="10">
  <rect   width="5"  height="5"/>
</svg>
`;
  assert.equal(
    minifySvg(source),
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="5" height="5"/></svg>'
  );
});

test('an SVG that already has its namespace is not given another', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
  assert.equal(minifySvg(svg), svg);
});

test('an SVG becomes a base64 data URL that decodes back, with non-ASCII text intact', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Café ☕</text></svg>';
  const url = svgToDataUrl(svg);
  assert.match(url, /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(Buffer.from(url.split(',')[1], 'base64').toString('utf8'), svg);
});

// ---- ELiDDI's own schema decides what is an error. Skipped unless it sits next door ----

const REAL_SCHEMA = new URL('../ELiDDI/config/config.schema.json', import.meta.url);
const hasLogin = existsSync(REAL_SCHEMA) && readFileSync(REAL_SCHEMA, 'utf8').includes('"login"');
const schemaErrors = (config) => {
  const schema = JSON.parse(readFileSync(REAL_SCHEMA, 'utf8'));
  return validateConfig(schema, config).filter((e) => e.path.startsWith('/general'));
};

test('the real schema accepts a data URL logo, an https logo and welcome text', { skip: !hasLogin }, () => {
  const config = withAccounts();
  setWelcomeText(config.general, 'Welcome to the study.');
  setLogoAlt(config.general, 'Study logo');
  setLogo(config.general, svgToDataUrl(minifySvg('<svg><rect width="1" height="1"/></svg>')));
  assert.deepEqual(schemaErrors(config), []);
  setLogo(config.general, HTTPS);
  assert.deepEqual(schemaErrors(config), []);
});

test('the real schema rejects a logo without alt text, an http logo and one over the cap', { skip: !hasLogin }, () => {
  const config = withAccounts();
  setLogo(config.general, HTTPS);
  assert.ok(schemaErrors(config).length > 0, 'no alt text');
  setLogoAlt(config.general, 'Logo');
  setLogo(config.general, 'http://example.org/logo.png');
  assert.ok(schemaErrors(config).length > 0, 'http');
  setLogo(config.general, png(LOGO_MAX_DATA_URL + 1));
  assert.ok(schemaErrors(config).length > 0, 'over the cap');
  setLogo(config.general, png(LOGO_MAX_DATA_URL));
  assert.deepEqual(schemaErrors(config), []);
});

test('the real schema accepts nothing set: a blank config is unchanged', { skip: !hasLogin }, () => {
  assert.deepEqual(schemaErrors(createBlankConfig()), []);
});

test('the largest login branding the schema allows fits a deploy of the default config', { skip: !hasLogin }, () => {
  const config = withAccounts();
  setWelcomeText(config.general, 'w'.repeat(600));
  setLogoAlt(config.general, 'a'.repeat(ALT_MAX));
  setLogo(config.general, png(LOGO_MAX_DATA_URL));
  assert.deepEqual(schemaErrors(config), []);
  assert.ok(dispatchSize(config, `${'e'.repeat(240)}@example.org`) < DISPATCH_LIMIT);
});

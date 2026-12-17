// run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from './validator.js';

// the part of ELiDDI's config.schema.json that governs server accounts
const schema = {
  type: 'object',
  properties: { general: { $ref: '#/definitions/general' } },
  definitions: {
    general: {
      type: 'object',
      required: ['experimentID'],
      if: { properties: { server_accounts: { const: true } }, required: ['server_accounts'] },
      then: { required: ['backend_url'] },
      properties: {
        experimentID: { type: 'string' },
        server_accounts: { type: 'boolean' },
        backend_url: { type: 'string', pattern: '^https?://[^\\s/?#]+(/[^\\s?#]*)?$' },
      },
    },
  },
};

const check = (general) => validateConfig(schema, { general: { experimentID: 'x', ...general } });

test('accounts off, or the setting absent: no backend_url needed', () => {
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ server_accounts: false }), []);
});

test('accounts on without a backend_url is an error', () => {
  const errors = check({ server_accounts: true });
  assert.deepEqual(errors, [{ path: '/general/backend_url', message: 'is required' }]);
});

test('accounts on with an empty backend_url is an error (it must be a URL)', () => {
  const errors = check({ server_accounts: true, backend_url: '' });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].path, '/general/backend_url');
});

test('accounts on with a good backend_url is valid, with or without a path or trailing slash', () => {
  for (const url of ['https://diary.example.org', 'https://diary.example.org/', 'http://localhost:5000/api']) {
    assert.deepEqual(check({ server_accounts: true, backend_url: url }), [], url);
  }
});

test('accounts on with a malformed backend_url is an error', () => {
  for (const url of ['diary.example.org', 'ftp://diary.example.org', 'https://bad host']) {
    assert.equal(check({ server_accounts: true, backend_url: url }).length, 1, url);
  }
});

test('a malformed backend_url is still an error with accounts off (the schema checks the shape)', () => {
  assert.equal(check({ server_accounts: false, backend_url: 'nope' }).length, 1);
});

test('const rejects a different value', () => {
  assert.deepEqual(validateConfig({ const: 3 }, 4), [{ path: '/', message: 'must be 3' }]);
});

test('if/then/else applies else when the condition does not match', () => {
  const s = { if: { const: 1 }, then: { type: 'string' }, else: { type: 'number' } };
  assert.deepEqual(validateConfig(s, 1), [{ path: '/', message: 'must be of type string' }]);
  assert.deepEqual(validateConfig(s, 2), []);
  assert.deepEqual(validateConfig(s, 'x'), [{ path: '/', message: 'must be of type number' }]);
});

// keywords added for general.day_restriction (ELiDDI epic #294)
test('maxItems and uniqueItems', () => {
  const s = { type: 'array', maxItems: 2, uniqueItems: true };
  assert.deepEqual(validateConfig(s, ['a', 'b']), []);
  assert.deepEqual(validateConfig(s, ['a', 'b', 'c']), [{ path: '/', message: 'must have at most 2 items' }]);
  assert.deepEqual(validateConfig(s, ['a', 'a']), [{ path: '/', message: 'must not repeat an item' }]);
});

test('minimum and multipleOf', () => {
  const s = { type: 'integer', minimum: 24, multipleOf: 24 };
  assert.deepEqual(validateConfig(s, 48), []);
  assert.deepEqual(validateConfig(s, 0), [{ path: '/', message: 'must be at least 24' }]);
  assert.deepEqual(validateConfig(s, 36), [{ path: '/', message: 'must be a multiple of 24' }]);
  assert.deepEqual(validateConfig(s, 48.5), [{ path: '/', message: 'must be of type integer' }]);
});

test('additionalProperties: false names the property that is not allowed', () => {
  const s = { type: 'object', properties: { a: { type: 'string' } }, additionalProperties: false };
  assert.deepEqual(validateConfig(s, { a: 'x' }), []);
  assert.deepEqual(validateConfig(s, { a: 'x', b: 1 }), [{ path: '/b', message: 'is not allowed here' }]);
});

test('not rejects data that matches, and anyOf matches when any alternative does', () => {
  const s = { type: 'object', not: { anyOf: [{ required: ['a'] }, { required: ['b'] }] } };
  assert.deepEqual(validateConfig(s, {}), []);
  assert.deepEqual(validateConfig(s, { c: 1 }), []);
  assert.deepEqual(validateConfig(s, { a: 1 }), [{ path: '/', message: 'is not allowed with these settings' }]);
  assert.deepEqual(validateConfig(s, { b: 1 }), [{ path: '/', message: 'is not allowed with these settings' }]);
});

test('anyOf on its own reports when nothing matches', () => {
  const s = { anyOf: [{ type: 'string' }, { type: 'number' }] };
  assert.deepEqual(validateConfig(s, 'x'), []);
  assert.deepEqual(validateConfig(s, 3), []);
  assert.equal(validateConfig(s, true).length, 1);
});

test('allOf does not stop the node own keywords from applying', () => {
  const s = {
    type: 'object',
    required: ['mode'],
    properties: { mode: { type: 'string' } },
    allOf: [{ properties: { mode: { enum: ['a', 'b'] } } }],
  };
  assert.deepEqual(validateConfig(s, { mode: 'a' }), []);
  assert.deepEqual(validateConfig(s, {}), [{ path: '/mode', message: 'is required' }]);
  assert.equal(validateConfig(s, { mode: 'c' }).length, 1);
});

test('maxLength limits a string', () => {
  const s = { type: 'string', maxLength: 3 };
  assert.deepEqual(validateConfig(s, 'abc'), []);
  assert.deepEqual(validateConfig(s, 'abcd'), [{ path: '/', message: 'must be at most 3 characters' }]);
});

test('oneOf needs exactly one alternative to match', () => {
  const s = { oneOf: [{ type: 'string', pattern: '^a' }, { type: 'string', pattern: 'z$' }] };
  assert.deepEqual(validateConfig(s, 'ab'), []);
  assert.deepEqual(validateConfig(s, 'xz'), []);
  assert.deepEqual(validateConfig(s, 'xy'), [{ path: '/', message: 'must match one of the allowed shapes' }]);
  assert.deepEqual(validateConfig(s, 'az'), [{ path: '/', message: 'must match only one of the allowed shapes' }]);
  assert.equal(validateConfig(s, 5).length, 1);
});

test('oneOf works on a property, and a missing property is left to required', () => {
  const s = { type: 'object', properties: { logo: { oneOf: [{ type: 'string', maxLength: 2 }, { type: 'number' }] } } };
  assert.deepEqual(validateConfig(s, {}), []);
  assert.deepEqual(validateConfig(s, { logo: 'ab' }), []);
  assert.deepEqual(validateConfig(s, { logo: 7 }), []);
  assert.deepEqual(validateConfig(s, { logo: 'abc' }), [
    { path: '/logo', message: 'must match one of the allowed shapes' },
  ]);
});

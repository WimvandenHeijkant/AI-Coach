import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAuthConfig } from '../src/auth/config.js';
import { sealer } from '../src/auth/router.js';
import { insideOnly } from '../src/middleware/headers.js';

const full = { OIDC_ISSUER: 'https://idp.test/', OIDC_CLIENT_ID: 'a', OIDC_CLIENT_SECRET: 'b', PUBLIC_BASE_URL: 'https://coach.test' };
test('a typo never turns sign-in off', () => {
  for (const v of ['1', 'yes', 'on', 'treu']) assert.throws(() => readAuthConfig({ ...full, AUTH_ENABLED: v }), /true or false/, v);
  assert.throws(() => readAuthConfig(full), /missing/);
  assert.throws(() => readAuthConfig({ ...full, AUTH_ENABLED: '' }), /missing/);
  for (const v of ['true', ' TRUE ']) assert.equal(readAuthConfig({ ...full, AUTH_ENABLED: v }).enabled, true);
  assert.equal(readAuthConfig({ ...full, AUTH_ENABLED: 'false' }).enabled, false);   // the way back in when locked out
  assert.equal(readAuthConfig({}).enabled, false);
});
test('a sign-in under way cannot be read or changed', () => {
  const { seal, open } = sealer(), sealed = seal({ state: 's' });
  assert.deepEqual(open(sealed), { state: 's' });
  assert.equal(open(`${sealed.slice(0, -2)}AA`), null);
  assert.equal(sealer().open(sealed), null);
  for (const bad of [null, '', 'abc']) assert.equal(open(bad), null);
});
test('the endpoints of the crawlers do not exist behind a reverse proxy', () => {
  const run = (headers) => { let status = 'next'; insideOnly({ get: (h) => headers[h] }, { status: (s) => { status = s; return { json() {} }; } }, () => {}); return status; };
  assert.equal(run({}), 'next');
  assert.equal(run({ 'x-forwarded-for': '1.2.3.4' }), 404);
});

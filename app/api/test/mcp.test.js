import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import express from 'express';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createVerifier, readMcpConfig } from '../src/mcp/auth.js';
import { shorten, withoutPrivate } from '../src/mcp/private.js';
import { mcpRouter } from '../src/mcp/router.js';

const auth = { enabled: true, clientId: 'gui', baseUrl: 'https://coach.test/', requiredGroup: 'coach' };
let idp, app, config, base, keys, other, userinfo = {};
const listen = (handler) => new Promise((ok) => { const s = http.createServer(handler).listen(0, () => ok(s)); });
const token = (claims = {}, { key = keys.privateKey, exp = '5m', aud = 'mcp', iss = config.issuer } = {}) =>
  new SignJWT({ name: 'Test', groups: ['coach'], ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'k' })
    .setIssuer(iss).setAudience(aud).setSubject('u1').setIssuedAt().setExpirationTime(exp).sign(key);

before(async () => {
  [keys, other] = [await generateKeyPair('RS256'), await generateKeyPair('RS256')];
  const jwk = { ...await exportJWK(keys.publicKey), kid: 'k', alg: 'RS256' };
  idp = await listen((req, res) => {
    res.setHeader('content-type', 'application/json');
    const at = `http://localhost:${idp.address().port}`;
    if (req.url.endsWith('openid-configuration')) return res.end(JSON.stringify({ issuer: `${at}/mcp/`, jwks_uri: `${at}/jwks`, userinfo_endpoint: `${at}/userinfo` }));
    res.end(JSON.stringify(req.url === '/jwks' ? { keys: [jwk] } : userinfo));
  });
  config = readMcpConfig(auth, { MCP_OIDC_ISSUER: `http://localhost:${idp.address().port}/mcp/`, MCP_OIDC_CLIENT_ID: 'mcp' });
  app = await listen(express().use(mcpRouter(config, { log: async () => {} })));
  base = `http://localhost:${app.address().port}`;
});
after(() => { idp.close(); app.close(); });

const call = (method, params, t) => fetch(`${base}/mcp`, { method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(t && { authorization: `Bearer ${t}` }) },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });

test('without a token the assistant learns where to sign in', async () => {
  const res = await call('tools/list', {});
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate'), /resource_metadata="https:\/\/coach\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
  const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.equal(meta.resource, 'https://coach.test/mcp');
  assert.deepEqual(meta.authorization_servers, [config.issuer]);
});

test('a good token works; only eleven tools write', async () => {
  const t = await token();
  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } }, t);
  assert.match((await init.json()).result.instructions, /followUpsDue/);
  const { result } = await (await call('tools/list', {}, t)).json();
  assert.ok(result.tools.length >= 8);
  assert.ok(result.tools.every((x) => x.annotations.destructiveHint === ['change_plan', 'remove_garmin_workout', 'move_garmin_workout', 'remove_route_from_garmin', 'save_training_guide'].includes(x.name) && x.inputSchema.type === 'object'));
  assert.deepEqual(result.tools.filter((x) => !x.annotations.readOnlyHint).map((x) => x.name),
    ['set_training_or_movement', 'change_plan', 'create_garmin_workout', 'remove_garmin_workout', 'move_garmin_workout', 'plan_route', 'put_route_in_garmin', 'remove_route_from_garmin', 'save_training_guide', 'add_note', 'update_note']);
  // only these reach outside AI Coach
  assert.deepEqual(result.tools.filter((x) => x.annotations.openWorldHint).map((x) => x.name), ['create_garmin_workout', 'remove_garmin_workout', 'move_garmin_workout', 'put_route_in_garmin', 'remove_route_from_garmin']);
});

test('wrong tokens are refused', async () => {
  const bad = { expired: token({}, { exp: '-5m' }), 'for the GUI': token({}, { aud: 'gui' }), 'other issuer': token({}, { iss: 'https://evil.test/' }),
    'other key': token({}, { key: other.privateKey }), garbage: 'abc' };
  for (const [name, t] of Object.entries(bad)) {
    const res = await call('tools/list', {}, await t);
    assert.equal(res.status, 401, name);
    assert.match(res.headers.get('www-authenticate'), /invalid_token/, name);
  }
  assert.equal((await call('tools/list', {}, await token({ groups: ['others'] }))).status, 403);
});

test('groups come from userinfo when the token has none', async () => {
  const verify = createVerifier(config);
  userinfo = { sub: 'u1', groups: ['coach'] };
  assert.equal((await verify(await token({ groups: undefined }))).subject, 'u1');
  userinfo = { sub: 'somebody else', groups: ['coach'] };
  await assert.rejects(verify(await token({ groups: undefined, n: 2 })));
});

test('bad input is explained, not run', async () => {
  const { result } = await (await call('tools/call', { name: 'get_daily_values', arguments: { from: '2026-12-20', to: '2026-12-01' } }, await token())).json();
  assert.ok(result.isError);
  assert.match(result.content[0].text, /on or before/);
});

test('long lists are shortened', () => {
  assert.deepEqual(shorten({ a: [1, 2, 3], b: 'x' }, 2), { a: [1, 2, '… 1 more left out'], b: 'x' });
});

test('settings', () => {
  assert.equal(readMcpConfig(auth, {}).enabled, false);
  assert.throws(() => readMcpConfig(auth, { MCP_OIDC_ISSUER: 'x' }), /both/);
  assert.throws(() => readMcpConfig(auth, { MCP_OIDC_ISSUER: 'x', MCP_OIDC_CLIENT_ID: 'gui' }), /different/);
  assert.throws(() => readMcpConfig({ ...auth, enabled: false }, { MCP_OIDC_ISSUER: 'x', MCP_OIDC_CLIENT_ID: 'mcp' }), /AUTH_ENABLED/);
});

test('locations and personal details are left out', () => {
  assert.deepEqual(withoutPrivate({ startLatitude: 52.1, ownerFullName: 'x', locationName: 'x', weatherStationDTO: { name: 'x' }, location: 'x', city: 'x', a: [{ endLongitude: 4, averageHR: 140, velocity: 3 }], elevationGain: 12, splitSummaries: 3 }),
    { a: [{ averageHR: 140, velocity: 3 }], elevationGain: 12, splitSummaries: 3 });
  assert.deepEqual(withoutPrivate({ metricDescriptors: [{ key: 'directLatitude', metricsIndex: 0 }, { key: 'directHeartRate', metricsIndex: 1, unit: { key: 'bpm' } }],
    activityDetailMetrics: [{ metrics: [52, 140] }], geoPolylineDTO: {} }), { columns: [{ name: 'directHeartRate', unit: 'bpm' }], rows: [[140]] });
});

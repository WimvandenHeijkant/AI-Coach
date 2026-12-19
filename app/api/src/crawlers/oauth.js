// Connecting a source that has its own sign-in page, such as Withings. The browser goes there
// and comes back with a code, which the worker trades for tokens. No token ever passes here.
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import * as db from '../db/connection.js';
import { awaitReturn, returned } from './logins.js';

const callback = (baseUrl, source) => `${baseUrl}api/crawlers/${source}/callback`;

export function authorizeUrl(baseUrl, source, { authorizeUrl: url, clientId, scope }) {
  const state = randomBytes(24).toString('base64url');
  awaitReturn(source, state);
  return `${url}?${new URLSearchParams({ response_type: 'code', client_id: clientId, scope, redirect_uri: callback(baseUrl, source), state })}`;
}

export function oauthCallback(baseUrl, requireUser) {
  const router = Router();
  router.get('/:source/callback', async (req, res, next) => {
    // Withings opens the address without anything when you register it, to see if it exists.
    if (req.query.code || req.query.error) return next();
    res.type('text/plain').send('AI Coach');
  }, requireUser, async (req, res) => {
    const { source } = req.params, { code, state } = req.query;
    const known = await db.queryOne('SELECT 1 FROM "Crawlers" WHERE source = $1', [source]);
    if (known) returned(source, String(state ?? ''), typeof code === 'string' ? { code, redirectUri: callback(baseUrl, source) } : null);
    res.redirect(`${baseUrl}#crawlers`);
  });
  return router;
}

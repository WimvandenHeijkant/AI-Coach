// Sign-in with any OpenID Connect provider, such as Authentik: authorization
// code flow with PKCE, handled on the server. The browser only gets a session cookie.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Router } from 'express';
import * as oidc from 'openid-client';
import { createSession, deleteSession, findSession, SESSION_HOURS } from './sessions.js';

const SESSION = 'ai_coach_session';
const LOGIN = 'ai_coach_login';
const LOGIN_MINUTES = 10;

// A sign-in under way is kept in the browser, encrypted: kept here, strangers could fill the list and push yours out.
export function sealer(key = randomBytes(32)) {
  return {
    seal(value) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      const text = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64url');
    },
    open(sealed) {   // null for anything we did not seal
      try {
        const bytes = Buffer.from(sealed ?? '', 'base64url'), cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 });
        cipher.setAuthTag(bytes.subarray(12, 28));
        return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
      } catch { return null; }
    },
  };
}

function cookie(req, name) {
  for (const part of (req.get('cookie') || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return null;
}

export function createAuth(config) {
  const router = Router();
  const { seal, open } = sealer();
  const base = config.baseUrl && new URL(config.baseUrl);
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: base?.protocol === 'https:', path: base?.pathname ?? '/' };
  const redirectUri = `${config.baseUrl}api/auth/callback`;

  // Looked up on first use and kept; a failed lookup is tried again next time.
  let provider;
  const getProvider = () => {
    const issuer = new URL(config.issuer);
    provider ??= oidc.discovery(issuer, config.clientId, config.clientSecret, undefined,
      { execute: issuer.protocol === 'http:' ? [oidc.allowInsecureRequests] : [], timeout: 10 })
      .catch((err) => { provider = undefined; throw err; });
    return provider;
  };

  const backWithError = (res, code) => res.redirect(`${config.baseUrl}?signin=${code}`);

  router.get('/me', async (req, res) => {
    const session = config.enabled ? await findSession(cookie(req, SESSION)) : null;
    res.json({
      enabled: config.enabled,
      user: session && { name: session.name },
      // The settings page shows these; without a session they are nobody's business.
      settings: !config.enabled || session
        ? { issuer: config.issuer, clientId: config.clientId, requiredGroup: config.requiredGroup, baseUrl: config.baseUrl } : null,
    });
  });

  router.get('/login', async (_req, res) => {
    if (!config.enabled) return res.redirect('../../');
    let client;
    try {
      client = await getProvider();
    } catch (err) {
      console.error('Sign-in provider cannot be reached:', err.code || err.message);
      return backWithError(res, 'unavailable');
    }
    const login = { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier() };
    res.cookie(LOGIN, seal({ ...login, expires: Date.now() + LOGIN_MINUTES * 60_000 }), { ...cookieOptions, maxAge: LOGIN_MINUTES * 60_000 });
    res.redirect(oidc.buildAuthorizationUrl(client, {
      redirect_uri: redirectUri, scope: 'openid profile email', state: login.state, nonce: login.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(login.verifier), code_challenge_method: 'S256',
    }).href);
  });

  router.get('/callback', async (req, res) => {
    if (!config.enabled) return res.redirect('../../');
    const login = open(cookie(req, LOGIN));
    res.clearCookie(LOGIN, cookieOptions);
    if (!login || login.expires < Date.now()) return backWithError(res, 'expired');
    try {
      const client = await getProvider();
      const url = new URL(redirectUri);
      url.search = new URL(req.originalUrl, 'http://localhost').search;
      const tokens = await oidc.authorizationCodeGrant(client, url, {
        pkceCodeVerifier: login.verifier, expectedState: login.state, expectedNonce: login.nonce, idTokenExpected: true,
      });
      let claims = tokens.claims();
      if (config.requiredGroup && !claims.groups) {
        claims = { ...claims, ...await oidc.fetchUserInfo(client, tokens.access_token, claims.sub) };
      }
      if (config.requiredGroup && !(Array.isArray(claims.groups) && claims.groups.includes(config.requiredGroup))) {
        return backWithError(res, 'forbidden');
      }
      const token = await createSession({ subject: claims.sub, name: claims.name || claims.preferred_username || claims.email || null });
      res.cookie(SESSION, token, { ...cookieOptions, maxAge: SESSION_HOURS * 3600_000 });
      res.redirect(config.baseUrl);
    } catch (err) {
      console.error('Sign-in failed:', err.code || err.name, err.error || '');
      backWithError(res, 'failed');
    }
  });

  router.post('/logout', async (req, res) => {
    const token = cookie(req, SESSION);
    if (token) await deleteSession(token);
    res.clearCookie(SESSION, cookieOptions);
    res.json({ ok: true });
  });

  async function requireUser(req, res, next) {
    if (!config.enabled) return next();
    req.user = await findSession(cookie(req, SESSION));
    if (req.user) return next();
    res.status(401).json({ error: 'Sign in first' });
  }

  return { router, requireUser };
}

// Who may use /mcp: a person who signed in at the identity provider through an
// AI assistant. The assistant finds the provider in our metadata (RFC 9728), and
// sends the access token with every request. Assistants have their own client at
// the provider, so a token of the GUI's client does not work here, or the reverse.
import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export const METADATA_PATH = '/.well-known/oauth-protected-resource';

export function readMcpConfig(auth, env = process.env) {
  const issuer = env.MCP_OIDC_ISSUER || '', clientId = env.MCP_OIDC_CLIENT_ID || '';
  const resource = `${auth.baseUrl}mcp`;
  if (!issuer && !clientId) return { enabled: false, resource };
  if (!issuer || !clientId) throw new Error('Set both MCP_OIDC_ISSUER and MCP_OIDC_CLIENT_ID in .env, or neither');
  if (!auth.enabled) throw new Error('The MCP server needs AUTH_ENABLED=true');
  // The same client would let a token meant for one be used for the other.
  if (clientId === auth.clientId) throw new Error('MCP_OIDC_CLIENT_ID must be a different client than OIDC_CLIENT_ID');
  return { enabled: true, issuer, clientId, resource, baseUrl: auth.baseUrl, requiredGroup: auth.requiredGroup };
}

export const protectedResource = (config) => ({
  resource: config.resource,
  authorization_servers: [config.issuer],
  // offline_access: without a refresh token you would have to sign in again all the time.
  scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
  bearer_methods_supported: ['header'],
  resource_name: 'AI Coach',
});

class Refused extends Error {}

export function createVerifier(config) {
  let provider;
  const getProvider = () => {
    provider ??= (async () => {
      const res = await fetch(`${config.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`The identity provider answered ${res.status}`);
      const found = await res.json();
      if (found.issuer !== config.issuer) throw new Error(`MCP_OIDC_ISSUER must be exactly ${found.issuer}`);
      return { keys: createRemoteJWKSet(new URL(found.jwks_uri)), userinfo: found.userinfo_endpoint };
    })().catch((err) => { provider = undefined; throw err; });
    return provider;
  };
  const groupsOf = new Map();   // token hash -> groups, when the token does not list them itself
  async function groups(claims, token, userinfo) {
    if (Array.isArray(claims.groups)) return claims.groups;
    const key = createHash('sha256').update(token).digest('hex'), now = Date.now();
    for (const [k, v] of groupsOf) if (v.until < now) groupsOf.delete(k);
    if (!groupsOf.has(key)) {
      const res = await fetch(userinfo, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      const info = res.ok ? await res.json() : {};
      if (info.sub !== claims.sub) return [];
      groupsOf.set(key, { list: Array.isArray(info.groups) ? info.groups : [], until: now + 5 * 60_000 });
    }
    return groupsOf.get(key).list;
  }

  return async function verify(token) {
    const { keys, userinfo } = await getProvider();
    let claims;
    try {
      ({ payload: claims } = await jwtVerify(token, keys, {
        issuer: config.issuer, audience: config.clientId, algorithms: ['RS256', 'ES256'], requiredClaims: ['exp', 'sub'], clockTolerance: 30 }));
    } catch (err) {
      if (err.code === 'ERR_JWKS_TIMEOUT' || !err.code?.startsWith('ERR_J')) throw err;   // the provider is the problem, not the token
      throw new Refused(err.code);
    }
    if (config.requiredGroup && !(await groups(claims, token, userinfo)).includes(config.requiredGroup)) {
      throw Object.assign(new Refused('not in the required group'), { forbidden: true });
    }
    return { subject: claims.sub, name: claims.name || claims.preferred_username || claims.email || null };
  };
}

export function mcpAuth(config, verify = createVerifier(config)) {
  const challenge = (error) => `Bearer resource_metadata="${config.baseUrl.replace(/\/$/, '')}${METADATA_PATH}/mcp"${error ? `, error="${error}"` : ''}`;
  return async (req, res, next) => {
    const [scheme, token] = (req.get('authorization') || '').split(' ');
    if (scheme.toLowerCase() !== 'bearer' || !token) {
      return res.status(401).set('WWW-Authenticate', challenge()).json({ error: 'Sign in first' });
    }
    try {
      req.user = await verify(token);
    } catch (err) {
      if (err.forbidden) return res.status(403).json({ error: 'Your account does not have access' });
      if (err instanceof Refused) {
        console.error('MCP token refused:', err.message);
        return res.status(401).set('WWW-Authenticate', challenge('invalid_token')).json({ error: 'Invalid or expired token' });
      }
      console.error('MCP sign-in check failed:', err.message);
      return res.status(503).json({ error: 'The identity provider cannot be reached' });
    }
    next();
  };
}

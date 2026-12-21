// Sign-in settings, from the environment (.env) only. Same choice as Identity
// Atlas: an endpoint that changes sign-in would be open whenever sign-in is off.
export function readAuthConfig(env = process.env) {
  // A typo here must not open the door, so anything unclear stops the start.
  const asked = String(env.AUTH_ENABLED ?? '').trim().toLowerCase();
  if (!['', 'true', 'false'].includes(asked)) throw new Error('AUTH_ENABLED in .env must be true or false');
  const enabled = asked === 'true';
  const meant = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'PUBLIC_BASE_URL'].filter((name) => env[name]);
  if (!asked && meant.length) throw new Error(`Set AUTH_ENABLED in .env to true or false: it is missing, but ${meant.join(', ')} is set`);
  const config = {
    enabled,
    issuer: env.OIDC_ISSUER || '',
    clientId: env.OIDC_CLIENT_ID || '',
    clientSecret: env.OIDC_CLIENT_SECRET || '',
    requiredGroup: env.OIDC_REQUIRED_GROUP || '',
    baseUrl: env.PUBLIC_BASE_URL ? `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}/` : '',
  };
  if (enabled) {
    const missing = Object.entries({
      OIDC_ISSUER: config.issuer, OIDC_CLIENT_ID: config.clientId,
      OIDC_CLIENT_SECRET: config.clientSecret, PUBLIC_BASE_URL: config.baseUrl,
    }).filter(([, value]) => !value).map(([name]) => name);
    // Refuse to start rather than run without the sign-in that was asked for.
    if (missing.length) throw new Error(`AUTH_ENABLED is true but these are missing in .env: ${missing.join(', ')}`);
  }
  return config;
}

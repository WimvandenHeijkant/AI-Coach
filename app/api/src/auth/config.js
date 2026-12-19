// Sign-in settings, from the environment (.env) only. Same choice as Identity
// Atlas: an endpoint that changes sign-in would be open whenever sign-in is off.
export function readAuthConfig(env = process.env) {
  const enabled = String(env.AUTH_ENABLED ?? '').toLowerCase() === 'true';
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

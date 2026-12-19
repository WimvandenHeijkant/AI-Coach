// Sign-ins in progress, in memory only: a password is handed to the worker
// once and is never written to the database or a log.
//
//   (returning ->) requested -> checking -> (code_required -> checking) -> connected | failed
const TIMEOUT_MS = 10 * 60_000;
const logins = new Map();

function current(source) {
  const login = logins.get(source);
  if (login && Date.now() - login.at > TIMEOUT_MS) {
    logins.delete(source);
    return undefined;
  }
  return login;
}

export const loginState = (source) => {
  const login = current(source);
  return login ? { state: login.state, message: login.message ?? null } : null;
};

// credentials: { email, password }, or { code, redirectUri } from a sign-in page elsewhere
export const requestLogin = (source, credentials) =>
  logins.set(source, { state: 'requested', credentials, at: Date.now() });

// The browser is at the sign-in page of the source. `secret` must come back with it.
export const awaitReturn = (source, secret) => logins.set(source, { state: 'returning', secret, at: Date.now() });
export function returned(source, secret, credentials) {
  const login = current(source);
  if (login?.state !== 'returning' || login.secret !== secret) return;   // not started here
  if (credentials) requestLogin(source, credentials);
  else logins.set(source, { state: 'failed', message: 'The sign-in was cancelled, or access was not given.', at: Date.now() });
}

export const clearLogin = (source) => logins.delete(source);

// For the worker: the credentials, once.
export function takeCredentials(source) {
  const login = current(source);
  if (login?.state !== 'requested') return null;
  logins.set(source, { state: 'checking', at: login.at });
  return login.credentials;
}

export function setLoginState(source, state, message) {
  const login = current(source);
  if (login) logins.set(source, { state, message, at: login.at });
}

export function submitCode(source, code) {
  const login = current(source);
  if (login?.state !== 'code_required') return false;
  logins.set(source, { state: 'checking', code, at: login.at });
  return true;
}

// For the worker, while it waits: the code, or that the user gave up.
export function takeCode(source) {
  const login = current(source);
  if (!login) return { cancelled: true };
  const { code = null } = login;
  delete login.code;
  return { code };
}

// The client ID and secret of an app, on their way to the worker that keeps them. Also in memory
// only, handed over once, and gone when the worker announces itself with the new client ID.
const apps = new Map();
export const offerApp = (source, app) => apps.set(source, { app, at: Date.now() });
export function appPending(source) {
  if (Date.now() - (apps.get(source)?.at ?? 0) > TIMEOUT_MS) apps.delete(source);
  return apps.has(source);
}
export function takeApp(source) {
  if (!appPending(source)) return null;
  const { app, at } = apps.get(source);
  apps.set(source, { app: null, at });
  return app;
}
export const appTaken = (source) => apps.delete(source);

// Sign-ins in progress, in memory only: a password is handed to the worker
// once and is never written to the database or a log.
//
//   requested -> checking -> (code_required -> checking) -> connected | failed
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

export const requestLogin = (source, email, password) =>
  logins.set(source, { state: 'requested', email, password, at: Date.now() });

export const clearLogin = (source) => logins.delete(source);

// For the worker: the credentials, once.
export function takeCredentials(source) {
  const login = current(source);
  if (login?.state !== 'requested') return null;
  const { email, password } = login;
  logins.set(source, { state: 'checking', at: login.at });
  return { email, password };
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

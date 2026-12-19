import { createHash, randomBytes } from 'node:crypto';
import * as db from '../db/connection.js';

export const SESSION_HOURS = 12;
const hash = (token) => createHash('sha256').update(token).digest('hex');

export async function createSession({ subject, name }) {
  const token = randomBytes(32).toString('base64url');
  await db.query('DELETE FROM "Sessions" WHERE "expiresAt" < now()');
  await db.query(`INSERT INTO "Sessions" ("tokenHash", subject, name, "expiresAt")
                  VALUES ($1, $2, $3, now() + $4 * interval '1 hour')`, [hash(token), subject, name, SESSION_HOURS]);
  return token;
}

export const findSession = (token) => (token
  ? db.queryOne('SELECT subject, name FROM "Sessions" WHERE "tokenHash" = $1 AND "expiresAt" > now()', [hash(token)])
  : null);

export const deleteSession = (token) => db.query('DELETE FROM "Sessions" WHERE "tokenHash" = $1', [hash(token)]);

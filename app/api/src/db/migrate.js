// Applies migrations/NNN_name.sql in order, each once and in its own transaction.
// Forward-only: to change the schema, add the next-numbered file.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as db from './connection.js';

const DIR = join(import.meta.dirname, 'migrations');

export async function runMigrations() {
  await db.query(`CREATE TABLE IF NOT EXISTS _migrations (
    filename TEXT PRIMARY KEY, "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const applied = new Set((await db.query('SELECT filename FROM _migrations')).rows.map((r) => r.filename));
  const pending = readdirSync(DIR).filter((f) => f.endsWith('.sql') && !applied.has(f)).sort();
  for (const filename of pending) {
    await db.tx(async (client) => {
      await client.query(readFileSync(join(DIR, filename), 'utf8'));
      await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [filename]);
    });
    console.log(`Migration applied: ${filename}`);
  }
}

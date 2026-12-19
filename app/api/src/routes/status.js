// What is in the database and how the syncs are doing. Counts only, no health data.
import { Router } from 'express';
import * as db from '../db/connection.js';

export function statusRouter() {
  const router = Router();
  router.get('/', async (_req, res) => {
    const [kinds, runs, size] = await Promise.all([
      db.query(`SELECT source, kind,
                  count(*) FILTER (WHERE status = 'ok')::int    AS ok,
                  count(*) FILTER (WHERE status = 'empty')::int AS empty,
                  count(*) FILTER (WHERE status = 'error')::int AS error,
                  min(day) FILTER (WHERE status = 'ok')::text   AS "firstDay",
                  max(day) FILTER (WHERE status = 'ok')::text   AS "lastDay",
                  max("lastError") AS "exampleError"
                FROM "RawRecords" GROUP BY source, kind ORDER BY source, kind`),
      db.query('SELECT * FROM "SyncRuns" ORDER BY id DESC LIMIT 5'),
      db.queryOne('SELECT pg_size_pretty(pg_database_size(current_database())) AS size'),
    ]);
    res.json({ databaseSize: size.size, runs: runs.rows, kinds: kinds.rows });
  });
  return router;
}

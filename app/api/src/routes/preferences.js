// Choices in the GUI, per person. Without sign-in everyone shares one set.
import express, { Router } from 'express';
import * as db from '../db/connection.js';

const OPTIONAL_TABS = ['assistants', 'authentication'];   // same as the optional ones in ui/src/main.jsx
const owner = (req) => req.user?.subject ?? 'anonymous';

export function preferencesRouter() {
  const router = Router();
  router.get('/', async (req, res) => {
    const row = await db.queryOne('SELECT "visibleTabs" FROM "Preferences" WHERE "user" = $1', [owner(req)]);
    res.json({ visibleTabs: row?.visibleTabs ?? [] });
  });
  router.put('/', express.json({ limit: '1kb' }), async (req, res) => {
    const tabs = req.body?.visibleTabs;
    if (!Array.isArray(tabs) || !tabs.every((t) => OPTIONAL_TABS.includes(t))) {
      return res.status(400).json({ error: `visibleTabs must be a list of: ${OPTIONAL_TABS.join(', ')}` });
    }
    await db.query(`INSERT INTO "Preferences" ("user", "visibleTabs") VALUES ($1, $2)
      ON CONFLICT ("user") DO UPDATE SET "visibleTabs" = excluded."visibleTabs", "updatedAt" = now()`, [owner(req), [...new Set(tabs)]]);
    res.json({ visibleTabs: tabs });
  });
  return router;
}

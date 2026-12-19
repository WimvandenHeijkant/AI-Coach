// The training guide in the GUI.
import express, { Router } from 'express';
import { z } from 'zod';
import * as db from '../db/connection.js';
import { currentGuide, guideChange, guideVersion, guideVersions, MOST_CHARACTERS, saveGuide } from '../guide.js';

export function guideRouter() {
  const router = Router();
  router.use(express.json({ limit: '1mb' }));
  const state = async (_req, res) => {
    const [guide, versions, settings] = await Promise.all([currentGuide(), guideVersions(), db.queryOne('SELECT language FROM "CoachSettings"')]);
    res.json({ ...guide, versions, language: settings.language, mostCharacters: MOST_CHARACTERS });
  };
  router.get('/', state);
  router.get('/versions/:version', async (req, res) => res.json(await guideVersion(req.params.version)));
  router.put('/', async (req, res) => {
    const { data, error } = z.strictObject(guideChange).safeParse(req.body);
    if (error) return res.status(400).json({ error: error.issues[0].message });
    await saveGuide(data, 'You');
    await state(req, res);
  });
  return router;
}

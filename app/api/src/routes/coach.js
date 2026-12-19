// The coach in the GUI.
import express, { Router } from 'express';
import { askCoach, checkCoach, coachState, connect, disconnect, messageAbout, places, saveSettings } from '../coach.js';

export function coachRouter() {
  const router = Router();
  router.use(express.json({ limit: '4kb' }));
  const state = async (_req, res) => res.json(await coachState());
  router.get('/', state);
  router.get('/places', async (req, res) => res.json(await places(req.query.name)));
  router.get('/activity/:id', async (req, res) => res.json({ message: await messageAbout(req.params.id) }));
  router.post('/check', async (_req, res) => { await checkCoach(); await state(_req, res); });
  router.post('/messages', async (req, res) => { askCoach(req.body); await state(req, res); });
  router.put('/settings', async (req, res) => { await saveSettings(req.body); await state(req, res); });
  router.put('/key', async (req, res) => { await connect(req.body); await state(req, res); });
  router.delete('/key', async (req, res) => { await disconnect(); await state(req, res); });
  return router;
}

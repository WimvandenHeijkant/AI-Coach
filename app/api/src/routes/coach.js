// The coach in the GUI.
import express, { Router } from 'express';
import { reply, sendWorkout } from '../coachReplies.js';
import { askCoach, checkCoach, coachState, connect, disconnect, messageAbout, places, savePlace, saveSettings } from '../coach.js';

export function coachRouter() {
  const router = Router();
  router.use(express.json({ limit: '4kb' }));
  const state = async (_req, res) => res.json(await coachState());
  router.get('/', state);
  router.get('/places', async (req, res) => res.json(await places(req.query.name)));
  router.get('/activity/:id', async (req, res) => res.json({ message: await messageAbout(req.params.id) }));
  router.post('/check', async (_req, res) => { await checkCoach(); await state(_req, res); });
  router.post('/messages', async (req, res) => { askCoach(req.body); await state(req, res); });
  const id = (req) => { const n = Number(req.params.id); if (!Number.isSafeInteger(n) || n < 1) throw Object.assign(new Error('Not found'), { status: 404, explain: true }); return n; };
  router.post('/messages/:id/replies', async (req, res) => res.json({ replies: await reply(id(req), req.body) }));
  router.post('/replies/:id/workout', async (req, res) => res.json({ replies: await sendWorkout(id(req)) }));
  router.put('/settings', async (req, res) => { await saveSettings(req.body); await state(req, res); });
  router.put('/place', async (req, res) => { await savePlace(req.body); res.json({ ok: true }); });
  router.put('/key', async (req, res) => { await connect(req.body); await checkCoach(); await state(req, res); });
  router.delete('/key', async (req, res) => { await disconnect(); await state(req, res); });
  return router;
}

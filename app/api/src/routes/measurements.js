// Reference points in the GUI: tests by a professional, and power meters that are off.
import express, { Router } from 'express';
import { z } from 'zod';
import { hasKey } from '../claude.js';
import { addTest, confirmTest, deleteTest, garminReference, labTests, readAgain, testFile } from '../labTests.js';
import { correctMeter, meterComparison, powerMeters, sensors } from '../power.js';

const correction = z.strictObject({ name: z.string().trim().max(60), percent: z.number().min(-50).max(50) });

export function measurementsRouter() {
  const router = Router(), json = express.json({ limit: '64kb' });
  router.get('/', async (_req, res) => {
    const [tests, meters, garmin, connected, used] = await Promise.all([labTests(), powerMeters(), garminReference(), hasKey(), sensors()]);
    const compared = await meterComparison(Object.fromEntries(meters.map((m) => [m.serial, m.percent])));
    res.json({ tests, garmin, connected, sensors: used, meters: meters.map((m) => ({ ...m, compared: compared[m.serial] ?? null })) });
  });
  // Claude takes at most 32 MB, and a PDF grows by a third on its way there.
  router.post('/tests', express.raw({ type: 'application/pdf', limit: '20mb' }), async (req, res) => {
    const name = String(req.query.name ?? '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 120) || 'test.pdf';
    res.status(201).json(await addTest(req.body, name));
  });
  router.post('/tests/:id/read', async (req, res) => res.json(await readAgain(req.params.id)));
  router.put('/tests/:id', json, async (req, res) => res.json(await confirmTest(req.params.id, req.body)));
  router.delete('/tests/:id', async (req, res) => { await deleteTest(req.params.id); res.json({ ok: true }); });
  router.get('/tests/:id/file', async (req, res) => {
    const { name, path } = await testFile(req.params.id);
    res.download(path, name);
  });
  router.put('/meters/:serial', json, async (req, res) => {
    const { data, error } = correction.safeParse(req.body);
    if (error) return res.status(400).json({ error: 'A name of at most 60 characters and a percentage between -50 and 50' });
    if (!(await powerMeters()).some((m) => m.serial === req.params.serial)) return res.status(404).json({ error: 'No such power meter' });
    await correctMeter(req.params.serial, data);
    res.json({ ok: true });
  });
  return router;
}

// Notes in the GUI.
import express, { Router } from 'express';
import { z } from 'zod';
import { addNote, deleteNote, newNote, notesBetween, noteUpdate, updateNote } from '../notes.js';

function read(shape, body) {
  const result = z.strictObject(shape).safeParse(body);
  if (result.success) return result.data;
  const { path, message } = result.error.issues[0];
  throw Object.assign(new Error(`${path.join('.')}: ${message}`), { status: 400 });
}

export function notesRouter() {
  const router = Router();
  router.use(express.json({ limit: '64kb' }));
  router.get('/', async (_req, res) => res.json(await notesBetween('0001-01-01', '9999-12-31', 500)));
  router.post('/', async (req, res) => res.status(201).json(await addNote(read(newNote, req.body), 'You')));
  router.put('/:id', async (req, res) => res.json(await updateNote(read(noteUpdate, { ...req.body, id: Number(req.params.id) }), 'You')));
  router.delete('/:id', async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.id) || !await deleteNote(req.params.id)) return res.status(404).json({ error: 'No such note' });
    res.json({ ok: true });
  });
  return router;
}

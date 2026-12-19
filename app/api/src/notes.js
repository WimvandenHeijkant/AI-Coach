// Notes by the athlete, from the GUI or through an AI assistant.
import { z } from 'zod';
import * as db from './db/connection.js';

export const KINDS = ['feeling', 'illness', 'injury', 'training', 'sleep', 'life', 'goal', 'other'];
const day = z.iso.date().describe('Day as YYYY-MM-DD');
const text = z.string().trim().min(1).max(4000);

export const newNote = {
  kind: z.enum(KINDS),
  text: text.describe('What the user said, short and in their own words and language. No interpretation or diagnosis of your own.'),
  fromDay: day.describe('First day it is about (YYYY-MM-DD). For "the last few weeks", the Monday it roughly began.'),
  toDay: day.optional().describe('Last day, if it is over. Leave out for a single day or when it is still going on.'),
  score: z.number().int().min(1).max(5).optional().describe('How the user felt, 1 (very bad) to 5 (very good). Only when they said so clearly.'),
  activityId: z.string().max(40).optional().describe('When it is about one activity: its id'),
  followUpOn: day.optional().describe('Ask about it again from this day on. Use it for anything unfinished, such as illness, an injury or feeling unwell; usually 2 to 7 days ahead.'),
  followUpQuestion: z.string().trim().max(500).optional().describe('What to ask then, in the language of the user'),
};
export const noteUpdate = {
  id: z.number().int().positive(),
  answer: text.optional().describe('What the user said now. It is added; the original stays.'),
  correctedText: text.optional().describe('Only when the note itself was wrong: the text it should have been'),
  kind: z.enum(KINDS).optional(), fromDay: day.optional(),
  toDay: day.optional().describe('The last day it lasted'),
  score: z.number().int().min(1).max(5).optional(),
  close: z.boolean().optional().describe('true when it is over or needs no more questions'),
  followUpOn: day.optional().describe('When it is not over: the next day to ask'),
  followUpQuestion: z.string().trim().max(500).optional(),
};

const explain = (message) => Object.assign(new Error(message), { explain: true, status: 400 });
const COLUMNS = `id::int, kind, text, "fromDay"::text, "toDay"::text, score, "activityId", "followUpOn"::text, "followUpQuestion",
  status, updates, "createdBy", "createdAt"`;

export async function addNote(note, by) {
  if (note.toDay && note.toDay < note.fromDay) throw explain('toDay is before fromDay.');
  return db.queryOne(`INSERT INTO "Notes" (kind, text, "fromDay", "toDay", score, "activityId", "followUpOn", "followUpQuestion", status, "createdBy")
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${COLUMNS}`,
  [note.kind, note.text, note.fromDay, note.toDay ?? null, note.score ?? null, note.activityId ?? null,
    note.followUpOn ?? null, note.followUpOn ? note.followUpQuestion ?? null : null, note.followUpOn ? 'open' : 'noted', by]);
}

export async function updateNote(change, by) {
  return db.tx(async (client) => {
    const old = (await client.query(`SELECT ${COLUMNS} FROM "Notes" WHERE id = $1 FOR UPDATE`, [change.id])).rows[0];
    if (!old) throw Object.assign(explain('No note with that id.'), { status: 404 });
    const next = mergeNote(old, change, by);
    if (next.toDay && next.toDay < next.fromDay) throw explain('toDay is before fromDay.');
    return (await client.query(`UPDATE "Notes" SET kind = $2, text = $3, "fromDay" = $4, "toDay" = $5, score = $6, "followUpOn" = $7,
      "followUpQuestion" = $8, status = $9, updates = $10, "updatedAt" = now() WHERE id = $1 RETURNING ${COLUMNS}`,
    [old.id, next.kind, next.text, next.fromDay, next.toDay, next.score, next.followUpOn, next.followUpQuestion, next.status, JSON.stringify(next.updates)])).rows[0];
  });
}

// The note after a change. Nothing the athlete said gets lost: answers are added, a corrected text is kept.
export function mergeNote(old, change, by, at = new Date().toISOString()) {
  if (change.close && change.followUpOn) throw explain('Either close the note or set a new followUpOn, not both.');
  const next = { ...old, updates: [...old.updates] };
  for (const key of ['kind', 'fromDay', 'toDay', 'score']) if (change[key] !== undefined) next[key] = change[key];
  if (change.correctedText && change.correctedText !== old.text) {
    next.updates.push({ at, by, previousText: old.text });
    next.text = change.correctedText;
  }
  if (change.answer) next.updates.push({ at, by, text: change.answer });
  if (change.close) Object.assign(next, { status: 'closed', followUpOn: null, followUpQuestion: null });
  else if (change.followUpOn) Object.assign(next, { status: 'open', followUpOn: change.followUpOn, followUpQuestion: change.followUpQuestion ?? old.followUpQuestion });
  else if (change.followUpQuestion && old.status === 'open') next.followUpQuestion = change.followUpQuestion;
  return next;
}

// Notes about any day in the range. One that is still open runs on until it is closed.
export const notesBetween = async (from, to, limit = 100) => (await db.query(
  `SELECT ${COLUMNS} FROM "Notes" WHERE "fromDay" <= $2 AND (CASE WHEN status = 'open' THEN COALESCE("toDay", 'infinity') ELSE COALESCE("toDay", "fromDay") END) >= $1
   ORDER BY "fromDay" DESC, id DESC LIMIT $3`, [from, to, limit])).rows;
export const openNotes = async () => (await db.query(`SELECT ${COLUMNS} FROM "Notes" WHERE status = 'open' ORDER BY "followUpOn", id`)).rows;
export const deleteNote = async (id) => (await db.query('DELETE FROM "Notes" WHERE id = $1', [id])).rowCount > 0;

// The training guide: the goal and philosophy of the athlete, as one Markdown text. The coach and
// AI assistants judge training by it. Versions are kept, so a save can always be undone.
import { z } from 'zod';
import * as db from './db/connection.js';

export const MOST_CHARACTERS = 50_000;   // about 14,000 tokens: it goes along with every message of the coach
const refuse = (message, status = 400) => Object.assign(new Error(message), { status, explain: true });

export const guideChange = {
  text: z.string().max(MOST_CHARACTERS, `The text is too long: at most ${MOST_CHARACTERS} characters.`)
    .describe('The complete text in Markdown. It replaces the whole guide, so include everything that should stay.'),
  replaces: z.number().int().min(0).describe('The version you read with get_training_guide and are replacing; 0 if there was none'),
};

// What is stored: the same line ends everywhere, and only text.
export function cleanText(text) {
  if (/[\0\uFFFD]/.test(text)) throw refuse('This is not a plain text file. Save it as .md or .txt first.');
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
}

const COLUMNS = 'id::int AS version, text, "createdBy" AS "savedBy", "createdAt" AS "savedAt"';
const NONE = { version: 0, text: '', savedBy: null, savedAt: null };
export const currentGuide = async () => await db.queryOne(`SELECT ${COLUMNS} FROM "TrainingGuides" ORDER BY id DESC LIMIT 1`) ?? NONE;
export const guideVersions = async () => (await db.query(`SELECT id::int AS version, length(text) AS characters, "createdBy" AS "savedBy", "createdAt" AS "savedAt"
  FROM "TrainingGuides" ORDER BY id DESC LIMIT 50`)).rows;
export async function guideVersion(version) {
  const found = /^\d{1,15}$/.test(version) && await db.queryOne(`SELECT ${COLUMNS} FROM "TrainingGuides" WHERE id = $1`, [version]);
  if (!found) throw refuse('No such version', 404);
  return found;
}

export async function saveGuide({ text, replaces }, by) {
  const clean = cleanText(text), old = await currentGuide();
  if (old.version === replaces && old.text === clean) return old;
  const saved = await db.queryOne(`INSERT INTO "TrainingGuides" (text, "createdBy")
    SELECT $1, $2 WHERE COALESCE((SELECT max(id) FROM "TrainingGuides"), 0) = $3 RETURNING ${COLUMNS}`, [clean, by, replaces]);
  if (!saved) throw refuse('The guide was changed in the meantime. Read it again before you save.', 409);
  return saved;
}

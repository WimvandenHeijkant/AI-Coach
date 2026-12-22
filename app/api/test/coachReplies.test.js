import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';

process.env.SECRETS_DIR = mkdtempSync(join(tmpdir(), 'coach-'));
writeFileSync(join(process.env.SECRETS_DIR, 'claude-key'), 'sk-test-key');
const { converse } = await import('../src/claude.js');
const { turns } = await import('../src/coachReplies.js');

const message = { kind: 'morning', verdict: 'go', title: 'Ride as planned', text: 'Go', tips: [], createdAt: '2026-12-22T07:00:00Z' };

test('the conversation: data and message first, then the turns; two answers in a row are one turn', () => {
  const list = turns('<data>…</data>', message, [
    { role: 'athlete', text: 'Okay, will do.' }, { role: 'athlete', text: 'Or rather run?' },
    { role: 'coach', text: 'Here is a run.', workout: { name: 'Run' }, workoutId: 3 }, { role: 'athlete', text: 'Thanks' },
  ]);
  assert.deepEqual(list.map((t) => t.role), ['user', 'assistant', 'user']);
  assert.deepEqual(list[0].content[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(list[0].content.slice(2).map((c) => c.text), ['Okay, will do.', 'Or rather run?']);
  assert.match(list[1].content[0].text, /You proposed: .*Run.*put it in Garmin/);
});

// A made-up Claude: answers in the given order, and keeps what it was sent.
const fake = (answers) => {
  const sent = [];
  return { sent, use: () => ({ beta: { messages: { create: async (body) => { sent.push(structuredClone(body)); return answers.shift(); } } } }) };
};
const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 };
const tools = [{ name: 'add_note', description: 'Save', input: z.object({ text: z.string() }), run: async ({ text }) => ({ saved: { id: 7, text } }) }];

test('tools are run, their results go back, and the last text is the answer', async () => {
  const thinking = { type: 'thinking', thinking: '', signature: 'abc' };
  const { sent, use } = fake([
    { stop_reason: 'tool_use', model: 'm', usage, content: [thinking, { type: 'tool_use', id: 't1', name: 'add_note', input: { text: 'hard' } }, { type: 'tool_use', id: 't2', name: 'add_note', input: { wrong: 1 } }] },
    { stop_reason: 'end_turn', model: 'm', usage, content: [{ type: 'text', text: 'Saved: it felt hard.' }] },
  ]);
  const answer = await converse({ system: 's', messages: [{ role: 'user', content: 'It felt hard' }], tools, use });
  assert.deepEqual(answer, { text: 'Saved: it felt hard.', model: 'm', inputTokens: 220, outputTokens: 10 });
  const [assistant, results] = sent[1].messages.slice(1);
  assert.deepEqual(assistant.content[0], thinking, 'the answer goes back unchanged');
  assert.equal(results.content[0].content, JSON.stringify({ saved: { id: 7, text: 'hard' } }));
  assert.equal(results.content[1].is_error, true);
  assert.equal(sent[0].tools[0].input_schema.type, 'object');
  assert.equal(sent[0].model, 'claude-opus-5-5');
});

test('a refusal or an endless loop becomes a message for the athlete', async () => {
  await assert.rejects(converse({ system: 's', messages: [], tools, use: fake([{ stop_reason: 'refusal', usage, content: [] }]).use }), /did not want/);
  const loop = Array.from({ length: 3 }, () => ({ stop_reason: 'tool_use', model: 'm', usage, content: [{ type: 'tool_use', id: 'x', name: 'add_note', input: { text: 'a' } }] }));
  await assert.rejects(converse({ system: 's', messages: [], tools, rounds: 3, use: fake(loop).use }), /too many steps/);
});

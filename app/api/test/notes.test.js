import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeNote } from '../src/notes.js';

const old = { id: 1, kind: 'illness', text: 'Felt unwell', fromDay: '2026-12-01', toDay: null, score: 2, status: 'open',
  followUpOn: '2026-12-22', followUpQuestion: 'Better?', updates: [] };

test('an answer closes the note and the original stays', () => {
  const n = mergeNote(old, { id: 1, answer: 'Better', close: true, toDay: '2026-12-20' }, 'ChatGPT', 'now');
  assert.deepEqual([n.text, n.status, n.followUpOn, n.toDay], ['Felt unwell', 'closed', null, '2026-12-20']);
  assert.deepEqual(n.updates, [{ at: 'now', by: 'ChatGPT', text: 'Better' }]);
  assert.deepEqual(old.updates, []);
});
test('not over yet: ask again later, with the same question', () => {
  const n = mergeNote(old, { id: 1, answer: 'Still tired', followUpOn: '2026-12-27' }, 'Claude');
  assert.deepEqual([n.status, n.followUpOn, n.followUpQuestion], ['open', '2026-12-27', 'Better?']);
});
test('a correction keeps the old text', () => {
  const n = mergeNote(old, { id: 1, correctedText: 'Had a cold' }, 'You', 'now');
  assert.deepEqual([n.text, n.status, n.updates], ['Had a cold', 'open', [{ at: 'now', by: 'You', previousText: 'Felt unwell' }]]);
});
test('closing and asking again at once is refused', () => {
  assert.throws(() => mergeNote(old, { id: 1, close: true, followUpOn: '2026-12-27' }, 'You'), /not both/);
});

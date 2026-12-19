import assert from 'node:assert/strict';
import { test } from 'node:test';
import { focusParts } from '../src/load.js';

test('load focus says which kind of effort is short of its target', () => {
  const focus = focusParts({ calendarDate: '2026-12-19', trainingBalanceFeedbackPhrase: 'ANAEROBIC_SHORTAGE',
    monthlyLoadAnaerobic: 39, monthlyLoadAnaerobicTargetMin: 133, monthlyLoadAnaerobicTargetMax: 400,
    monthlyLoadAerobicHigh: 726, monthlyLoadAerobicHighTargetMin: 460, monthlyLoadAerobicHighTargetMax: 861,
    monthlyLoadAerobicLow: 765, monthlyLoadAerobicLowTargetMin: 273, monthlyLoadAerobicLowTargetMax: 674 });
  assert.deepEqual(focus.parts.map((p) => [p.id, p.status]), [['anaerobic', 'below'], ['highAerobic', 'within'], ['lowAerobic', 'above']]);
  assert.equal(focus.feedback, 'anaerobic_shortage');
});

test('load focus without targets has no verdict', () => {
  assert.deepEqual(focusParts({ calendarDate: '2026-12-19', monthlyLoadAnaerobic: 5 }).parts.map((p) => p.status), [null, null, null]);
});

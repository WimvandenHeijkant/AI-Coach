// Was a workout done as planned? Compares each planned step with the lap the watch made of it.
// Only for workouts started on the watch: otherwise no lap says which step it was. No database here.

const JUDGE_SPEED = 20, JUDGE_HEART = 120;   // seconds: shorter than this GPS speed and heart rate say too little
const SHORT = 0.8, SLACK = 0.02;
const WORK = new Set(['active', 'interval']);

// The steps in the order they are to be done, with every repeat written out.
export function expandSteps(steps) {
  const list = [];
  for (const [i, s] of (Array.isArray(steps) ? steps : []).entries()) {
    if (s.durationType !== 'REPEAT_UNTIL_STEPS_CMPLT') { list.push({ ...s, index: s.stepIndex ?? i }); continue; }
    const from = list.findIndex((x) => x.index === s.durationValue);
    if (from < 0) continue;
    const part = list.slice(from);
    for (let n = 1; n < Math.min(s.targetValue ?? 1, 100); n += 1) list.push(...part);
  }
  return list;
}

const METRIC = { HEART_RATE: ['heartRate', JUDGE_HEART], SPEED: ['speed', JUDGE_SPEED], POWER: ['power', 0], POWER_3S: ['power', 0] };
function judge(step, lap) {
  const metres = step.durationType === 'DISTANCE', planned = ['TIME', 'DISTANCE'].includes(step.durationType) ? step.durationValue : null;
  const [metric, least] = METRIC[step.targetType] ?? [], low = step.targetValueLow, high = step.targetValueHigh;
  const row = { kind: step.intensity?.toLowerCase() ?? null, seconds: metres ? null : planned, metres: metres ? planned : null, metric: low && high ? metric : null, low: low || null, high: high || null,
    didSeconds: lap?.seconds ?? null, did: (metric && lap?.[metric]) ?? null };
  if (!lap) return { ...row, verdict: 'missing' };
  if (planned && (metres ? lap.metres : lap.seconds) < planned * SHORT) return { ...row, verdict: 'short' };
  if (!row.metric || row.did == null || lap.seconds < least) return { ...row, verdict: 'done' };   // done, but nothing to say about how hard
  return { ...row, verdict: row.did < low * (1 - SLACK) ? 'easy' : row.did > high * (1 + SLACK) ? 'hard' : 'on_target' };
}

// laps: [{ step, seconds, metres, heartRate, speed, power }]. Null when the laps do not tell the step.
export function execution(steps, laps) {
  const planned = expandSteps(steps).filter((s) => s.durationValue > 0), byStep = new Map();
  let last = null;
  for (const l of laps ?? []) {
    if (l.step == null) { last = null; continue; }
    if (last?.step === l.step) {   // an automatic lap within a step
      const total = last.seconds + l.seconds, mean = (k) => (last[k] == null || l[k] == null ? last[k] ?? l[k] : (last[k] * last.seconds + l[k] * l.seconds) / total);
      Object.assign(last, { heartRate: mean('heartRate'), speed: mean('speed'), power: mean('power'), metres: (last.metres ?? 0) + (l.metres ?? 0), seconds: total });
      continue;
    }
    last = { ...l };
    byStep.set(l.step, [...(byStep.get(l.step) ?? []), last]);
  }
  if (!planned.length || !byStep.size) return null;
  const rows = planned.map((s) => judge(s, byStep.get(s.index)?.shift())), work = rows.filter((r) => WORK.has(r.kind)), count = (v) => work.filter((r) => r.verdict === v).length;
  return { rows, work: { planned: work.length, missing: count('missing'), short: count('short'), easy: count('easy'), hard: count('hard'), good: count('on_target') + count('done') } };
}

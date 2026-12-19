// Garmin has many types per sport; for totals and matching they are grouped.
const GROUPS = [
  [/cycl|bik|ride/, 'cycling'], [/run/, 'running'], [/swim/, 'swimming'],
  [/walk|hik/, 'walking'], [/strength/, 'strength'],
];
export const sportGroup = (type) => GROUPS.find(([pattern]) => pattern.test(type ?? ''))?.[1] ?? (type || 'other');

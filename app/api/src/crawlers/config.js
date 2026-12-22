const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

// Checks what the GUI sends and returns the config to store.
export function validateConfig(input, manifest) {
  const { scheduled, intervalHours, historyFrom = null, disabledGroups = [] } = input ?? {};
  const quickMinutes = manifest.quick ? input?.quickMinutes ?? manifest.quick.defaultMinutes : null;
  if (typeof scheduled !== 'boolean') throw badRequest('scheduled must be true or false');
  if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 168) {
    throw badRequest('intervalHours must be between 1 and 168');
  }
  if (historyFrom !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(historyFrom) && !Number.isNaN(Date.parse(historyFrom)))) {
    throw badRequest('historyFrom must be a date');
  }
  const optional = new Set(manifest.groups.filter((g) => !g.required).map((g) => g.id));
  if (!Array.isArray(disabledGroups) || disabledGroups.some((g) => !optional.has(g))) {
    throw badRequest('disabledGroups contains an unknown or required group');
  }
  if (manifest.quick && !(Number.isInteger(quickMinutes) && (quickMinutes === 0 || (quickMinutes >= 5 && quickMinutes <= 120)))) {
    throw badRequest('quickMinutes must be 0 (off) or between 5 and 120');
  }
  return { scheduled, intervalHours, historyFrom, disabledGroups, ...(manifest.quick && { quickMinutes }) };
}

// What an assistant reads goes to its supplier. Where someone lives and who they
// are is not needed for coaching, so it never leaves through the MCP server.
const HIDDEN_FIELD = /lat(itude)?$|lon(gitude)?$|latitude|longitude|polyline|geopoint|email|birth|owner|displayname|fullname|profileimage|userprofile|profileid|userid|userroles|serial|unitid|deviceid|uuid|macaddress|phone|address|^author$|consumer|location|firstname|lastname|weatherstation|^(city|country|state|region|postalcode)$/i;
export const HIDDEN_KINDS = new Set(['user_profile', 'user_settings', 'personal_information', 'profile_base', 'devices',
  'historical_devices', 'withings_devices', 'sensors', 'primary_training_device', 'courses', 'activity_file']);

// Keeps the start of long lists, such as a measurement per minute, and says so.
export function shorten(value, most = 60) {
  if (Array.isArray(value)) {
    const list = value.slice(0, most).map((v) => shorten(v, most));
    return value.length > most ? [...list, `… ${value.length - most} more left out`] : list;
  }
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shorten(v, most)]));
}

export function withoutPrivate(value) {
  if (Array.isArray(value)) return value.map(withoutPrivate);
  if (!value || typeof value !== 'object') return value;
  // Charts are lists of numbers with the names beside them: drop those columns too.
  if (Array.isArray(value.metricDescriptors) && Array.isArray(value.activityDetailMetrics)) {
    const keep = value.metricDescriptors.filter((d) => !HIDDEN_FIELD.test(d.key));
    return {
      columns: keep.map((d) => ({ name: d.key, unit: d.unit?.key })),
      rows: value.activityDetailMetrics.map((m) => keep.map((d) => m.metrics[d.metricsIndex] ?? null)),
    };
  }
  return Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== null && !HIDDEN_FIELD.test(k)).map(([k, v]) => [k, withoutPrivate(v)]));
}

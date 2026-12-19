// The weather from Open-Meteo, which needs no account. It gets a rounded place (about 10 km) and nothing else.
const GEO = process.env.GEOCODING_URL || 'https://geocoding-api.open-meteo.com', API = process.env.WEATHER_URL || 'https://api.open-meteo.com';
const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Weather service: ${res.status}`);
  return res.json();
};
const KIND = [[0, 'clear'], [3, 'cloudy'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'showers'], [86, 'snow showers'], [99, 'thunderstorm']];
const kind = (code) => KIND.find(([most]) => code <= most)?.[1] ?? null;

export async function findPlaces(name) {
  const { results = [] } = await get(`${GEO}/v1/search?${new URLSearchParams({ name, count: 6, language: 'en', format: 'json' })}`);
  return results.map((r) => ({ name: [r.name, r.admin1, r.country].filter(Boolean).join(', '), latitude: Math.round(r.latitude * 10) / 10, longitude: Math.round(r.longitude * 10) / 10 }));
}

// Today from the current hour and tomorrow, every second hour of the day.
export function readForecast(w, now) {
  const h = w.hourly;
  const hours = h.time.map((time, i) => ({ time, temperatureC: h.temperature_2m[i], feelsLikeC: h.apparent_temperature[i], rainChancePercent: h.precipitation_probability[i],
    rainMm: h.precipitation[i], windKmh: h.wind_speed_10m[i], sky: kind(h.weather_code[i]) }));
  return { sun: w.daily.time.map((day, i) => ({ day, up: w.daily.sunrise[i].slice(11), down: w.daily.sunset[i].slice(11) })),
    hours: hours.filter((x) => x.time >= now.slice(0, 13) && Number(x.time.slice(11, 13)) >= 6 && Number(x.time.slice(11, 13)) <= 22 && Number(x.time.slice(11, 13)) % 2 === 0) };
}
export async function forecast({ latitude, longitude }, now) {
  return readForecast(await get(`${API}/v1/forecast?${new URLSearchParams({ latitude, longitude, timezone: 'auto', forecast_days: 2, daily: 'sunrise,sunset',
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,weather_code' })}`), now);
}

// The location of this browser, for the weather. Rounded to about 10 km before it leaves the browser.
import { api } from './api.js';

const tenth = (v) => Math.round(v * 10) / 10;
export const browserPlace = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) { reject(new Error('This browser does not give a location.')); return; }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ name: 'Location of your browser', latitude: tenth(coords.latitude), longitude: tenth(coords.longitude), browser: true }),
    (e) => reject(new Error(e.code === 1 ? 'Your browser does not allow the location. Allow it for this site, or type a place.' : 'Your browser could not find the location. Try again, or type a place.')),
    { maximumAge: 30 * 60_000, timeout: 8000 });
});

// Keeps the place up to date, unless one was typed. Asks permission the first time; after a no the browser does not ask again.
export async function followBrowser(settings) {
  if (settings.place && !settings.place.browser) return;
  const place = await browserPlace().catch(() => null);
  if (place && (place.latitude !== settings.place?.latitude || place.longitude !== settings.place?.longitude)) await api('coach/place', { method: 'PUT', body: place });
}

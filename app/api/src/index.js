import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { resetReading } from './labTests.js';
import { closePool } from './db/connection.js';
import { readAuthConfig } from './auth/config.js';
import { startRouteWork } from './maps/store.js';

const app = createApp();   // first: it checks the settings
const { enabled, requiredGroup } = readAuthConfig();
if (!enabled) console.warn('WARNING: sign-in is off. Everyone who can reach this port can see and change everything.');
else if (!requiredGroup) console.warn('OIDC_REQUIRED_GROUP is not set: everyone your identity provider lets in can see everything.');
await runMigrations();
await resetReading();
const server = app.listen(process.env.PORT || 3001, () => console.log('API ready'));
startRouteWork();   // lays recorded activities on the map, in the background
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => closePool().finally(() => process.exit(0))));
}

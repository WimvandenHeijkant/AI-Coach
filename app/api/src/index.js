import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { resetReading } from './labTests.js';
import { closePool } from './db/connection.js';

const app = createApp();   // first: it checks the settings
await runMigrations();
await resetReading();
const server = app.listen(process.env.PORT || 3001, () => console.log('API ready'));
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => closePool().finally(() => process.exit(0))));
}

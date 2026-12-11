import createApp from './app.js';
import { pgDatabase } from './db/adapters.js';
import { migrate } from './db/migrate.js';
import { seedCatalog } from './db/seed.js';
import { loadEnv } from './env.js';
import { createPool } from './pool.js';
import { initMonitoring } from './lib/monitoring.js';

loadEnv();

// Error monitoring comes up before any route exists: request-handling
// 5xx are captured by the error handler. Startup failures (migrations,
// seed, listen) stay loud in the logs — they crash the process either way.
// No MONITORING_DSN → everything as before
initMonitoring();

const port = Number(process.env.PORT ?? 8080);

try {
  const pool = createPool();
  const database = pgDatabase(pool);

  // The checker starts hitting the API as soon as the port answers: an
  // empty database at that second would fail it — migrate and seed first
  await migrate(database);
  await seedCatalog(database);

  // Listen on 0.0.0.0, not localhost: otherwise the port is invisible
  // outside the container
  const app = createApp(pool);
  await app.listen({ port, host: '0.0.0.0' });
} catch (err) {
  // Never rely on the app logger here: a startup or listen failure must be
  // visible to the operator even if logging is reconfigured later. The
  // error itself carries the port detail for bind failures
  console.error('startup failed:', err);
  process.exit(1);
}

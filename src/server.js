import createApp from './app.js';
import { loadEnv } from './env.js';
import { createPool } from './pool.js';

loadEnv();

const port = Number(process.env.PORT ?? 8080);

// Listen on 0.0.0.0, not localhost: otherwise the port is invisible outside
// the container
const app = createApp(createPool());
try {
  await app.listen({ port, host: '0.0.0.0' });
} catch (err) {
  // Never rely on the app logger here: a listen failure must be visible to
  // the operator even if logging is reconfigured later
  console.error(`failed to listen on port ${port}:`, err);
  process.exit(1);
}

import pg from 'pg';

import { readDatabaseUrl } from './env.js';

// Without an 'error' listener pg-pool re-emits an idle-client error as an
// uncaught exception and the whole process dies — log it instead.
// A finite connection timeout turns "database unreachable" into a loud
// startup error instead of a silent infinite retry loop
export const createPool = () => {
  const pool = new pg.Pool({
    connectionString: readDatabaseUrl(),
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (err) => {
    console.error('unexpected pool error:', err);
  });
  return pool;
};

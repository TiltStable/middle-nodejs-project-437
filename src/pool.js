import pg from 'pg';

import { readDatabaseUrl } from './env.js';

// Without an 'error' listener pg-pool re-emits an idle-client error as an
// uncaught exception and the whole process dies — log it instead
export const createPool = () => {
  const pool = new pg.Pool({ connectionString: readDatabaseUrl() });
  pool.on('error', (err) => {
    console.error('unexpected pool error:', err.message);
  });
  return pool;
};

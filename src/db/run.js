import { pgDatabase } from './adapters.js';
import { migrate } from './migrate.js';
import { seedCatalog } from './seed.js';
import { loadEnv } from '../env.js';
import { createPool } from '../pool.js';

const command = process.argv[2];

if (command !== 'migrate' && command !== 'seed') {
  console.error('usage: node src/db/run.js migrate|seed');
  process.exit(1);
}

loadEnv();

const pool = createPool();
const database = pgDatabase(pool);

try {
  if (command === 'migrate') {
    await migrate(database);
    console.log('migrations applied');
  } else {
    await seedCatalog(database);
    console.log('catalog seeded');
  }
} catch (err) {
  console.error(`${command} failed:`, err);
  // process.exit skips finally blocks, so close the pool here explicitly
  await pool.end().catch(() => {});
  process.exit(1);
}

// pg.Pool keeps idle clients alive and would hang the process forever
await pool.end().catch((err) => {
  console.error('pool shutdown failed:', err.message);
});

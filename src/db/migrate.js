import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// SQL migrations live next to the source; sorting by filename keeps the
// order stable across filesystems (001_..., 002_..., ...)
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');

const readMigration = (name) => readFileSync(join(migrationsDir, name), 'utf8');

// Applies migrations/*.sql in filename order, tracking applied files in
// schema_migrations. Each migration runs in a transaction: a failure rolls
// the file back, so a re-run starts from a clean state instead of a
// half-created schema that would break the second attempt
export const migrate = async (database) => {
  await database.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const { rows } = await database.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((row) => row.name));

  for (const name of readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    if (applied.has(name)) {
      continue;
    }

    try {
      await database.withTransaction(async (tx) => {
        await tx.exec(readMigration(name));
        await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      });
    } catch (err) {
      // Re-throw with the file name: an operator must know which migration
      // broke startup without decoding SQL syntax errors
      throw new Error(`migration ${name} failed: ${err.message}`, { cause: err });
    }
  }
};

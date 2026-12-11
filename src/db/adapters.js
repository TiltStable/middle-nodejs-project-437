// Database adapters: one interface for migrations and seeding, two engines.
// Both pg.Pool (production) and PGlite (tests) speak the same SQL, so the
// same migrate/seed code runs everywhere — tests exercise production
// queries, not stand-ins.
//
// 🔴 This module must not import '@electric-sql/pglite': production installs
// devDependencies away (npm ci --omit=dev), so the PGlite instance always
// comes in from the caller (tests, dev scripts), never from here.
//
// Interface: query(sql, params) -> {rows}, exec(sql) for multi-statement
// DDL, withTransaction(fn) running fn(tx) atomically.

export const pgDatabase = (pool) => ({
  query: (sql, params) => pool.query(sql, params),
  exec: (sql) => pool.query(sql),
  // pg.Pool hands out a different client per query, so BEGIN on one
  // connection and the migration DDL on another would be a broken
  // split transaction — the work must stay on one session
  withTransaction: async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tx = {
        query: (sql, params) => client.query(sql, params),
        exec: (sql) => client.query(sql),
      };
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      // A dead connection fails ROLLBACK too: rethrow the original error
      // (it names the real cause), not the cleanup failure
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        throw new Error(
          `transaction failed (${err.message}) and ROLLBACK also failed (${rollbackErr.message})`,
          { cause: err },
        );
      }
      throw err;
    } finally {
      client.release();
    }
  },
});

export const pgliteDatabase = (db) => ({
  query: (sql, params) => db.query(sql, params),
  exec: (sql) => db.exec(sql),
  // PGlite is a single-session engine: consecutive queries run on the same
  // connection, so plain BEGIN/COMMIT statements are session-scoped
  withTransaction: async (fn) => {
    await db.query('BEGIN');
    try {
      const result = await fn({
        query: (sql, params) => db.query(sql, params),
        exec: (sql) => db.exec(sql),
      });
      await db.query('COMMIT');
      return result;
    } catch (err) {
      // Same guard as the pg adapter: the original error must survive a
      // failed rollback attempt
      try {
        await db.query('ROLLBACK');
      } catch (rollbackErr) {
        throw new Error(
          `transaction failed (${err.message}) and ROLLBACK also failed (${rollbackErr.message})`,
          { cause: err },
        );
      }
      throw err;
    }
  },
});

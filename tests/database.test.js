import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PGlite } from '@electric-sql/pglite';

import { pgliteDatabase } from '../src/db/adapters.js';
import { migrate } from '../src/db/migrate.js';
import { seedCatalog } from '../src/db/seed.js';

// Tests run against PGlite — the same WASM Postgres engine, so migrations
// and seed execute the same SQL as they do against pg.Pool in production
let db;
let database;

beforeAll(async () => {
  db = new PGlite();
  database = pgliteDatabase(db);
  await migrate(database);
  await seedCatalog(database);
});

afterAll(async () => {
  await db.close();
});

const count = async (table) => {
  const { rows } = await database.query(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0].n;
};

describe('migrations', () => {
  it('are idempotent: a second run changes nothing and does not fail', async () => {
    await expect(migrate(database)).resolves.toBeUndefined();

    const { rows } = await database.query(
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    // seven domain tables + schema_migrations
    expect(rows[0].n).toBe(8);
  });

  it('create all seven domain tables', async () => {
    const { rows } = await database.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const names = rows.map((row) => row.table_name);
    for (const table of [
      'categories',
      'products',
      'promo_blocks',
      'users',
      'orders',
      'order_items',
      'sessions',
    ]) {
      expect(names).toContain(table);
    }
  });

  it('enforce one promo block per product with a unique index', async () => {
    const { rows } = await database.query(
      `SELECT indexdef FROM pg_indexes
       WHERE tablename = 'promo_blocks' AND indexdef LIKE 'CREATE UNIQUE%'`,
    );
    expect(rows.some((row) => row.indexdef.includes('product_id'))).toBe(true);

    // the constraint itself rejects a second block on an occupied product
    const occupied = await database.query(
      'SELECT product_id FROM promo_blocks ORDER BY product_id LIMIT 1',
    );
    await expect(
      database.query('INSERT INTO promo_blocks (title, text, product_id) VALUES ($1, $2, $3)', [
        'Duplicate block',
        'must not insert',
        occupied.rows[0].product_id,
      ]),
    ).rejects.toMatchObject({ code: '23505' });
  });
});

describe('catalog seed', () => {
  it('is idempotent: a second run does not duplicate rows', async () => {
    const before = {
      categories: await count('categories'),
      products: await count('products'),
      promos: await count('promo_blocks'),
    };

    await seedCatalog(database);

    const after = {
      categories: await count('categories'),
      products: await count('products'),
      promos: await count('promo_blocks'),
    };
    expect(after).toEqual(before);
    expect(after.products).toBeGreaterThanOrEqual(12);
  });

  it('satisfies the catalog data requirements', async () => {
    expect(await count('categories')).toBeGreaterThanOrEqual(3);

    const perCategory = await database.query(
      'SELECT category_id, count(*)::int AS n FROM products GROUP BY category_id',
    );
    for (const row of perCategory.rows) {
      expect(row.n).toBeGreaterThanOrEqual(2);
    }

    // an unavailable product stays in the catalog and keeps the cart out
    const unavailable = await database.query(
      'SELECT count(*)::int AS n FROM products WHERE NOT available',
    );
    expect(unavailable.rows[0].n).toBeGreaterThanOrEqual(1);

    // the frontend draws a placeholder when imageUrl is absent
    const noImage = await database.query(
      'SELECT count(*)::int AS n FROM products WHERE image_url IS NULL',
    );
    expect(noImage.rows[0].n).toBeGreaterThanOrEqual(1);

    // prices of different orders: a price filter must actually cut the output
    const cheap = await database.query(
      'SELECT count(*)::int AS n FROM products WHERE price < 20000',
    );
    const expensive = await database.query(
      'SELECT count(*)::int AS n FROM products WHERE price > 100000',
    );
    const total = await count('products');
    expect(cheap.rows[0].n).toBeGreaterThan(0);
    expect(expensive.rows[0].n).toBeGreaterThan(0);
    expect(cheap.rows[0].n + expensive.rows[0].n).toBeLessThan(total);

    // enough products for at least two pages at the default perPage of 6
    const pages = await database.query('SELECT ceil(count(*) / 6.0)::int AS n FROM products');
    expect(pages.rows[0].n).toBeGreaterThanOrEqual(2);

    // every promo points at an available product, no product in two blocks
    const promos = await database.query(
      `SELECT p.product_id, pr.available
       FROM promo_blocks p
       JOIN products pr ON pr.id = p.product_id`,
    );
    expect(promos.rows.length).toBeGreaterThanOrEqual(2);
    const productIds = promos.rows.map((row) => row.product_id);
    expect(new Set(productIds).size).toBe(productIds.length);
    for (const row of promos.rows) {
      expect(row.available).toBe(true);
    }
  });

  it('seeds catalog only: users and orders stay empty', async () => {
    // users appear only through registration; orders only through checkout
    for (const table of ['users', 'orders', 'order_items']) {
      expect(await count(table)).toBe(0);
    }
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PGlite } from '@electric-sql/pglite';

import createApp from '../src/app.js';
import { pgliteDatabase } from '../src/db/adapters.js';
import { migrate } from '../src/db/migrate.js';
import { seedCatalog } from '../src/db/seed.js';
import { createStaticDirFixture } from './helpers.js';

let staticDir;
let db;
let database;
let app;

beforeAll(async () => {
  staticDir = createStaticDirFixture();
  db = new PGlite();
  database = pgliteDatabase(db);
  await migrate(database);
  await seedCatalog(database);
  app = createApp(database, { logger: false, publicDir: staticDir.dir });
});

afterAll(async () => {
  await app.close();
  await db.close();
  staticDir.cleanup();
});

const list = (query) => app.inject({ method: 'GET', url: `/api/products${query}` });

const fullProductShape = (product) => {
  expect(typeof product.id).toBe('string');
  expect(typeof product.slug).toBe('string');
  expect(typeof product.name).toBe('string');
  expect(typeof product.description).toBe('string');
  expect(product.price).toEqual({ amount: expect.any(Number), currency: 'RUB' });
  expect(Number.isInteger(product.price.amount)).toBe(true);
  expect(typeof product.categoryId).toBe('string');
  expect(product.available).toEqual(expect.any(Boolean));
  if ('imageUrl' in product) {
    expect(typeof product.imageUrl).toBe('string');
  }
};

describe('GET /api/products (list)', () => {
  it('answers 200 with {items, meta} and the full product shape without filters', async () => {
    const response = await list('');

    expect(response.statusCode).toBe(200);
    const page = response.json();
    expect(page.meta).toEqual({ page: 1, perPage: 6, total: 14, totalPages: 3 });
    expect(page.items.length).toBe(6);
    for (const product of page.items) {
      fullProductShape(product);
    }
  });

  it('keeps unavailable products visible without the availability filter', async () => {
    const response = await list('');

    const page = response.json();
    const withUnavailable = [...page.items];
    let totalUnavailable = withUnavailable.filter((item) => !item.available).length;
    while (withUnavailable.length < page.meta.total) {
      const next = await list(`?page=${Math.ceil(withUnavailable.length / 6) + 1}`);
      for (const item of next.json().items) {
        withUnavailable.push(item);
      }
      totalUnavailable = withUnavailable.filter((item) => !item.available).length;
    }
    expect(totalUnavailable).toBe(2);
  });

  it('filters by category slug and treats an empty category as no filter', async () => {
    const gpu = await list('?category=videokarty');
    expect(gpu.statusCode).toBe(200);
    const gpuPage = gpu.json();
    expect(gpuPage.meta.total).toBe(5);
    const categoryId = gpuPage.items[0].categoryId;
    for (const item of gpuPage.items) {
      expect(item.categoryId).toBe(categoryId);
    }

    const all = await list('?category=');
    expect(all.json().meta.total).toBe(14);
  });

  it('filters by inclusive price bounds, one bound alone works', async () => {
    const atLeast = await list('?priceMin=49990');
    // inclusive: both 49990 products (RX 7800 XT, Ryzen 9 7950X) plus
    // 54990, 119990, 199990
    expect(atLeast.json().meta.total).toBe(5);
    for (const item of atLeast.json().items) {
      expect(item.price.amount).toBeGreaterThanOrEqual(49990);
    }

    const atMost = await list('?priceMax=8990');
    expect(atMost.json().meta.total).toBe(1);
    expect(atMost.json().items[0].price.amount).toBe(8990);
  });

  it('matches the name substring case-insensitively', async () => {
    const lower = await list('?q=rtx');
    const upper = await list('?q=RTX');
    expect(lower.json().meta.total).toBe(4);
    expect(upper.json().meta.total).toBe(4);
    expect(upper.json().items.map((item) => item.name)).toEqual(
      lower.json().items.map((item) => item.name),
    );

    const nvidia = await list('?q=geForce');
    expect(nvidia.json().meta.total).toBe(4);

    const nothing = await list('?q=zzz-no-such-product');
    expect(nothing.statusCode).toBe(200);
    expect(nothing.json()).toEqual({
      items: [],
      meta: { page: 1, perPage: 6, total: 0, totalPages: 0 },
    });
  });

  it('keeps only available products when requested', async () => {
    const response = await list('?available=true');

    expect(response.json().meta.total).toBe(12);
    for (const item of response.json().items) {
      expect(item.available).toBe(true);
    }
  });

  it('answers 400 for available=1: the contract declares boolean, not number', async () => {
    // The frontend sends only String(true); Ajv in the default Fastify
    // setup does not coerce '1' into a boolean, and the course demands
    // 400 for a wrong-typed parameter
    const response = await list('?available=1');

    expect(response.statusCode).toBe(400);
    expect(response.json().type).toBe('/problems/validation-error');
  });

  it('combines filters', async () => {
    const response = await list('?available=true&priceMax=20000');

    const page = response.json();
    expect(page.meta.total).toBe(4);
    for (const item of page.items) {
      expect(item.available).toBe(true);
      expect(item.price.amount).toBeLessThanOrEqual(20000);
    }
  });

  it('serves disjoint pages with stable order', async () => {
    const first = (await list('?page=1')).json();
    const second = (await list('?page=2')).json();
    const third = (await list('?page=3')).json();

    expect(second.meta).toEqual({ page: 2, perPage: 6, total: 14, totalPages: 3 });
    expect(second.items.length).toBe(6);
    expect(third.items.length).toBe(2);

    const seen = new Set();
    for (const item of [...first.items, ...second.items, ...third.items]) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
    }
    expect(seen.size).toBe(14);
  });

  it('answers an empty page with the real total beyond the last page', async () => {
    const response = await list('?page=99');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [],
      meta: { page: 99, perPage: 6, total: 14, totalPages: 3 },
    });
  });

  it('answers 200 with an empty list when priceMin exceeds priceMax', async () => {
    const response = await list('?priceMin=30000&priceMax=1000');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [],
      meta: { page: 1, perPage: 6, total: 0, totalPages: 0 },
    });
  });

  it('strips empty-string values before they become filters', async () => {
    const response = await list('?priceMax=&q=&category=');

    expect(response.statusCode).toBe(200);
    expect(response.json().meta.total).toBe(14);
  });

  it.each([
    ['page below the range', 'page=0'],
    ['negative page', 'page=-1'],
    ['non-numeric page', 'page=abc'],
    ['page beyond int32', 'page=2147483648'],
    ['perPage below the range', 'perPage=0'],
    ['perPage above the range', 'perPage=49'],
    ['non-numeric perPage', 'perPage=abc'],
    ['non-numeric priceMin', 'priceMin=abc'],
    ['priceMin beyond int32', 'priceMin=2147483648'],
    ['non-boolean available', 'available=maybe'],
  ])('answers 400 validation-error for %s', async (_name, query) => {
    const response = await list(`?${query}`);

    expect(response.statusCode).toBe(400);
    expect(response.json().type).toBe('/problems/validation-error');
  });
});

describe('GET /api/products/{productId} (card)', () => {
  it('answers 200 with the full product from the database', async () => {
    const seeded = await database.query('SELECT id FROM products WHERE slug = $1', [
      'nvidia-geforce-rtx-4070',
    ]);
    const id = String(seeded.rows[0].id);

    const response = await app.inject({ method: 'GET', url: `/api/products/${id}` });

    expect(response.statusCode).toBe(200);
    const product = response.json();
    fullProductShape(product);
    expect(product.slug).toBe('nvidia-geforce-rtx-4070');
    expect(product.price).toEqual({ amount: 54990, currency: 'RUB' });
  });

  it('answers 404 with the exact problem body for an unknown id', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/products/999999' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      type: '/problems/not-found',
      title: 'Resource not found',
      status: 404,
    });
  });

  it('answers 404, never 500, for a non-numeric and an out-of-range id', async () => {
    const notNumeric = await app.inject({ method: 'GET', url: '/api/products/abc' });
    expect(notNumeric.statusCode).toBe(404);
    expect(notNumeric.json().type).toBe('/problems/not-found');

    const beyondInt32 = await app.inject({ method: 'GET', url: '/api/products/2147483648' });
    expect(beyondInt32.statusCode).toBe(404);
    expect(beyondInt32.json().type).toBe('/problems/not-found');
  });
});

describe('GET /api/promos', () => {
  it('answers promos with the full product embedded from the database', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/promos' });

    expect(response.statusCode).toBe(200);
    const promos = response.json();
    expect(Array.isArray(promos)).toBe(true);
    expect(promos.length).toBeGreaterThanOrEqual(2);

    // promo ids are the PROMO table ids, not the joined product ids: an
    // unaliased duplicate id column would silently overwrite them
    const seeded = await database.query('SELECT id FROM promo_blocks ORDER BY id');
    expect(promos.map((promo) => promo.id)).toEqual(seeded.rows.map((row) => String(row.id)));

    const productIds = promos.map((promo) => promo.product.id);
    expect(new Set(productIds).size).toBe(productIds.length);
    for (const promo of promos) {
      expect(typeof promo.title).toBe('string');
      expect(typeof promo.text).toBe('string');
      fullProductShape(promo.product);
      expect(promo.product.available).toBe(true);
    }
  });

  it('answers 200 with an empty array when nothing is seeded', async () => {
    // the homepage must stay working with zero promo blocks in the database
    const freshDb = new PGlite();
    const freshDatabase = pgliteDatabase(freshDb);
    await migrate(freshDatabase);
    const freshApp = createApp(freshDatabase, { logger: false, publicDir: staticDir.dir });

    const response = await freshApp.inject({ method: 'GET', url: '/api/promos' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);

    await freshApp.close();
    await freshDb.close();
  });
});

describe('total consistency', () => {
  it('meta.total equals the number of items across all pages for a combo filter', async () => {
    const first = (await list('?category=videokarty&priceMin=30000&available=true')).json();
    expect(first.meta.total).toBeGreaterThan(0);

    let collected = first.items.length;
    let lastPage = first;
    while (
      lastPage.items.length + (lastPage.meta.page - 1) * 6 < lastPage.meta.total &&
      lastPage.meta.page <= first.meta.totalPages
    ) {
      lastPage = (
        await list(
          `?category=videokarty&priceMin=30000&available=true&page=${lastPage.meta.page + 1}`,
        )
      ).json();
      collected += lastPage.items.length;
    }

    expect(collected).toBe(first.meta.total);
  });
});

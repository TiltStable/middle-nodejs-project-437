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

describe('GET /api/categories', () => {
  it('answers 200 from the database with the contract shape', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/categories' });

    expect(response.statusCode).toBe(200);
    const categories = response.json();
    expect(Array.isArray(categories)).toBe(true);
    expect(categories.length).toBeGreaterThanOrEqual(3);
    expect(categories.map((category) => category.slug)).toContain('videokarty');
    for (const category of categories) {
      expect(typeof category.id).toBe('string');
      expect(Object.keys(category).sort()).toEqual(['id', 'name', 'slug']);
    }
  });

  it('answers in a stable order across requests', async () => {
    const first = await app.inject({ method: 'GET', url: '/api/categories' });
    const second = await app.inject({ method: 'GET', url: '/api/categories' });
    expect(second.json()).toEqual(first.json());
  });

  it('fails loudly without a database instead of falling back to stubs', async () => {
    const stublessApp = createApp(null, { logger: false, publicDir: staticDir.dir });

    const response = await stublessApp.inject({ method: 'GET', url: '/api/categories' });

    expect(response.statusCode).toBe(500);
    expect(response.json().type).toBe('/problems/internal-error');

    await stublessApp.close();
  });
});

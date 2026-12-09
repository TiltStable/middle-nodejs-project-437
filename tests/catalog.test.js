import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import createApp from '../src/app.js';
import { createStaticDirFixture } from './helpers.js';

let staticDir;

beforeEach(() => {
  staticDir = createStaticDirFixture();
});

afterEach(() => {
  staticDir.cleanup();
});

const buildApp = () => createApp(null, { logger: false, publicDir: staticDir.dir });

describe('catalog stubs', () => {
  it('GET /api/categories returns a non-empty array of categories', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/categories' });

    expect(response.statusCode).toBe(200);
    const categories = response.json();
    expect(Array.isArray(categories)).toBe(true);
    expect(categories.length).toBeGreaterThanOrEqual(2);
    for (const category of categories) {
      expect(typeof category.id).toBe('string');
      expect(category.slug).toMatch(/^[a-z]+$/);
      expect(typeof category.name).toBe('string');
    }

    await app.close();
  });

  it('GET /api/products returns {items, meta} with full product shape', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/products' });

    expect(response.statusCode).toBe(200);
    const page = response.json();
    expect(Array.isArray(page.items)).toBe(true);
    expect(page.items.length).toBeGreaterThanOrEqual(2);
    expect(page.meta).toEqual({
      page: 1,
      perPage: 6,
      total: page.items.length,
      totalPages: 1,
    });
    for (const product of page.items) {
      expect(typeof product.id).toBe('string');
      expect(typeof product.slug).toBe('string');
      expect(product.price).toEqual({ amount: expect.any(Number), currency: 'RUB' });
      expect(Number.isInteger(product.price.amount)).toBe(true);
      expect(typeof product.categoryId).toBe('string');
      expect(typeof product.available).toBe('boolean');
    }

    await app.close();
  });

  it('GET /api/promos returns promos with the product embedded in full', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/promos' });

    expect(response.statusCode).toBe(200);
    const promos = response.json();
    expect(Array.isArray(promos)).toBe(true);
    expect(promos.length).toBeGreaterThanOrEqual(2);
    for (const promo of promos) {
      expect(typeof promo.title).toBe('string');
      expect(typeof promo.text).toBe('string');
      expect(promo.product.price.currency).toBe('RUB');
    }

    await app.close();
  });

  it('GET /api/products/{id} returns the product from the stub list', async () => {
    const app = buildApp();

    const found = await app.inject({ method: 'GET', url: '/api/products/101' });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({ id: '101', slug: 'nvidia-geforce-rtx-4070' });

    const missing = await app.inject({ method: 'GET', url: '/api/products/nope' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      type: '/problems/not-found',
      title: 'Resource not found',
      status: 404,
    });

    await app.close();
  });

  it('GET /api/me answers 401 unauthorized to an anonymous visitor', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      type: '/problems/unauthorized',
      title: expect.any(String),
      status: 401,
    });

    await app.close();
  });
});

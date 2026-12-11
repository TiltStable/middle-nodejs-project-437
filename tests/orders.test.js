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

// app.inject does not keep cookies: the saved header is passed manually,
// exactly like the course's curl -b scenario
const sidFrom = (response) => {
  const header = response.headers['set-cookie'];
  const match = /sid=[^;]+/.exec(Array.isArray(header) ? header[0] : header);
  expect(match, 'expected the session cookie to be set').toBeTruthy();
  return match[0];
};

let userCounter = 0;
const registerUser = async (email) => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/users',
    payload: { email, password: 'secret1' },
  });
  expect(response.statusCode).toBe(201);
  return { cookie: sidFrom(response), user: response.json() };
};

const productIdBySlug = async (slug) => {
  const { rows } = await database.query('SELECT id FROM products WHERE slug = $1', [slug]);
  expect(rows.length).toBe(1);
  return String(rows[0].id);
};

// Builds an authorized order request: extra unknown fields (total/price)
// are part of the server-trust test scenario
const placeOrder = async (cookie, payload) =>
  app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: { cookie },
    payload,
  });

const fullOrderShape = (order) => {
  expect(typeof order.id).toBe('string');
  expect(order.status).toBe('paid');
  expect(typeof order.createdAt).toBe('string');
  expect(Number.isNaN(Date.parse(order.createdAt))).toBe(false);
  expect(order.total).toEqual({ amount: expect.any(Number), currency: 'RUB' });
  expect(Array.isArray(order.items)).toBe(true);
  for (const item of order.items) {
    expect(typeof item.productId).toBe('string');
    expect(typeof item.productName).toBe('string');
    expect(item.priceAtPurchase).toEqual({ amount: expect.any(Number), currency: 'RUB' });
    expect(Number.isInteger(item.quantity)).toBe(true);
  }
  expect(typeof order.shipping.method).toBe('string');
  expect(typeof order.shipping.recipientName).toBe('string');
  expect(typeof order.shipping.phone).toBe('string');
};

describe('POST /api/orders authorization', () => {
  it('answers 401 unauthorized to an anonymous visitor', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        items: [{ productId: '1', quantity: 1 }],
        shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().type).toBe('/problems/unauthorized');
  });

  it('answers 401 to an anonymous request whose body shape is also broken', async () => {
    // authorization runs in preValidation, before the form check
    const response = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [] },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().type).toBe('/problems/unauthorized');
  });

  it('answers 401 on GET /api/orders without a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/orders' });

    expect(response.statusCode).toBe(401);
  });
});

describe('POST /api/orders (checkout)', () => {
  it('creates a delivery order with server-computed total and snapshots', async () => {
    const { cookie } = await registerUser('buyer1@example.com');
    const gpuId = await productIdBySlug('nvidia-geforce-rtx-4070');
    const cpuId = await productIdBySlug('amd-ryzen-5-7600x');

    const response = await placeOrder(cookie, {
      items: [
        { productId: gpuId, quantity: 1 },
        { productId: cpuId, quantity: 2 },
      ],
      shipping: {
        method: 'delivery',
        recipientName: 'Иван',
        phone: '+7 900 000-00-00',
        address: 'ул. Ленина, 1',
      },
      // the server must ignore client-sent money fields entirely
      total: 1,
      price: 1,
    });

    expect(response.statusCode).toBe(201);
    const order = response.json();
    fullOrderShape(order);
    expect(order.status).toBe('paid');
    // 54990 + 19990 * 2, computed from the database — not the client's "1"
    expect(order.total).toEqual({ amount: 94970, currency: 'RUB' });
    expect(order.items.map((item) => item.productId)).toEqual([gpuId, cpuId]);
    expect(order.items[0].productName).toBe('NVIDIA GeForce RTX 4070');
    expect(order.items[0].priceAtPurchase).toEqual({ amount: 54990, currency: 'RUB' });
    expect(order.items[1].quantity).toBe(2);
    expect(order.shipping).toEqual({
      method: 'delivery',
      recipientName: 'Иван',
      phone: '+7 900 000-00-00',
      address: 'ул. Ленина, 1',
    });

    // snapshots are written to the database as copies
    const stored = await database.query(
      'SELECT product_name, unit_price FROM order_items ORDER BY id',
    );
    expect(stored.rows.map((row) => row.product_name)).toContain('NVIDIA GeForce RTX 4070');
    expect(stored.rows.every((row) => row.unit_price > 0)).toBe(true);
  });

  it('creates a pickup order and omits the address field entirely', async () => {
    const { cookie } = await registerUser('buyer2@example.com');
    const mbId = await productIdBySlug('asus-prime-b650m-a');

    const response = await placeOrder(cookie, {
      items: [{ productId: mbId, quantity: 1 }],
      shipping: { method: 'pickup', recipientName: 'Пётр', phone: '222' },
    });

    expect(response.statusCode).toBe(201);
    const order = response.json();
    fullOrderShape(order);
    expect('address' in order.shipping).toBe(false);
  });

  it('requires a non-empty address for delivery after the form check', async () => {
    const { cookie } = await registerUser('buyer3@example.com');
    const cpuId = await productIdBySlug('amd-ryzen-5-7600x');

    const missing = await placeOrder(cookie, {
      items: [{ productId: cpuId, quantity: 1 }],
      shipping: { method: 'delivery', recipientName: 'Иван', phone: '111' },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().type).toBe('/problems/address-required');

    const whitespace = await placeOrder(cookie, {
      items: [{ productId: cpuId, quantity: 1 }],
      shipping: { method: 'delivery', recipientName: 'Иван', phone: '111', address: '    ' },
    });
    expect(whitespace.statusCode).toBe(400);
    expect(whitespace.json().type).toBe('/problems/address-required');
  });

  it('checks the form before the address: missing phone stays a validation error', async () => {
    const { cookie } = await registerUser('buyer4@example.com');
    const cpuId = await productIdBySlug('amd-ryzen-5-7600x');

    const response = await placeOrder(cookie, {
      items: [{ productId: cpuId, quantity: 1 }],
      shipping: { method: 'delivery', recipientName: 'Иван', address: 'ул. Ленина, 1' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().type).toBe('/problems/validation-error');
  });

  it.each([
    [
      'empty items array',
      { items: [], shipping: { method: 'pickup', recipientName: 'A', phone: '1' } },
    ],
    [
      'zero quantity',
      {
        items: [{ productId: '1', quantity: 0 }],
        shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
      },
    ],
    [
      'quantity above 99',
      {
        items: [{ productId: '1', quantity: 100 }],
        shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
      },
    ],
    [
      'fractional quantity',
      {
        items: [{ productId: '1', quantity: 2.5 }],
        shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
      },
    ],
    ['missing shipping', { items: [{ productId: '1', quantity: 1 }] }],
  ])('answers 400 validation-error for %s', async (_name, payload) => {
    const { cookie } = await registerUser(`form-${userCounter++}@example.com`);

    const response = await placeOrder(cookie, payload);

    expect(response.statusCode).toBe(400);
    expect(response.json().type).toBe('/problems/validation-error');
  });

  it('sums duplicate products into one position and rejects a summed quantity above 99', async () => {
    const { cookie } = await registerUser('buyer5@example.com');
    const mbId = await productIdBySlug('asus-prime-b650m-a');

    const merged = await placeOrder(cookie, {
      items: [
        { productId: mbId, quantity: 2 },
        { productId: mbId, quantity: 3 },
      ],
      shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
    });
    expect(merged.statusCode).toBe(201);
    expect(merged.json().items.length).toBe(1);
    expect(merged.json().items[0].quantity).toBe(5);
    expect(merged.json().total).toEqual({ amount: 64950, currency: 'RUB' });

    const overflow = await placeOrder(cookie, {
      items: [
        { productId: mbId, quantity: 60 },
        { productId: mbId, quantity: 60 },
      ],
      shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
    });
    expect(overflow.statusCode).toBe(400);
    expect(overflow.json().type).toBe('/problems/validation-error');
  });
});

describe('unavailable products', () => {
  it('collects ALL problematic ids and creates nothing', async () => {
    const { cookie } = await registerUser('buyer6@example.com');
    const gpuId = await productIdBySlug('nvidia-geforce-rtx-4070');
    const unavailableId = await productIdBySlug('nvidia-geforce-rtx-4090');

    // the suite shares one database: "creates nothing" means no NEW order
    const ordersBefore = await database.query('SELECT count(*)::int AS n FROM orders');

    const response = await placeOrder(cookie, {
      items: [
        { productId: gpuId, quantity: 1 },
        { productId: unavailableId, quantity: 1 },
        { productId: '999999', quantity: 1 },
        { productId: 'abc', quantity: 1 },
      ],
      shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
    });

    expect(response.statusCode).toBe(400);
    const problem = response.json();
    expect(problem.type).toBe('/problems/unavailable-items');
    // the available gpu is NOT in the list; missing and non-numeric are
    expect(problem.unavailableProductIds).toEqual([unavailableId, '999999', 'abc']);

    const ordersAfter = await database.query('SELECT count(*)::int AS n FROM orders');
    expect(ordersAfter.rows[0].n).toBe(ordersBefore.rows[0].n);
  });
});

describe('GET /api/orders (cabinet)', () => {
  it('lists only the current user orders, newest first', async () => {
    const buyerA = await registerUser('cabinet-a@example.com');
    const buyerB = await registerUser('cabinet-b@example.com');
    const cpuId = await productIdBySlug('amd-ryzen-5-7600x');

    const first = await placeOrder(buyerA.cookie, {
      items: [{ productId: cpuId, quantity: 1 }],
      shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
    });
    expect(first.statusCode).toBe(201);
    const firstId = first.json().id;

    const second = await placeOrder(buyerA.cookie, {
      items: [{ productId: cpuId, quantity: 2 }],
      shipping: { method: 'delivery', recipientName: 'A', phone: '1', address: 'ул. 2' },
    });
    expect(second.statusCode).toBe(201);

    const mine = await app.inject({
      method: 'GET',
      url: '/api/orders',
      headers: { cookie: buyerA.cookie },
    });
    expect(mine.statusCode).toBe(200);
    const orders = mine.json();
    fullOrderShape(orders[0]);
    // newest first: the delivery order created second comes first
    expect(orders.map((order) => order.id)).toEqual([second.json().id, firstId]);

    const theirs = await app.inject({
      method: 'GET',
      url: '/api/orders',
      headers: { cookie: buyerB.cookie },
    });
    expect(theirs.statusCode).toBe(200);
    expect(theirs.json()).toEqual([]);
  });

  it('serves an own order and answers 404 for a foreign, missing, or non-numeric id', async () => {
    const buyerA = await registerUser('cabinet-c@example.com');
    const buyerB = await registerUser('cabinet-d@example.com');
    const gpuId = await productIdBySlug('nvidia-geforce-rtx-4070');

    const created = await placeOrder(buyerA.cookie, {
      items: [{ productId: gpuId, quantity: 1 }],
      shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
    });
    const ownId = created.json().id;

    const own = await app.inject({
      method: 'GET',
      url: `/api/orders/${ownId}`,
      headers: { cookie: buyerA.cookie },
    });
    expect(own.statusCode).toBe(200);
    fullOrderShape(own.json());
    expect(own.json().id).toBe(ownId);

    const foreign = await app.inject({
      method: 'GET',
      url: `/api/orders/${ownId}`,
      headers: { cookie: buyerB.cookie },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().type).toBe('/problems/not-found');

    const missing = await app.inject({
      method: 'GET',
      url: '/api/orders/999999',
      headers: { cookie: buyerA.cookie },
    });
    expect(missing.statusCode).toBe(404);

    const notNumeric = await app.inject({
      method: 'GET',
      url: '/api/orders/abc',
      headers: { cookie: buyerA.cookie },
    });
    expect(notNumeric.statusCode).toBe(404);
  });
});

describe('order snapshot', () => {
  it('keeps purchase-time prices when the catalog changes', async () => {
    const { cookie } = await registerUser('snapshot@example.com');
    const gpuId = await productIdBySlug('nvidia-geforce-rtx-4070');

    const created = await placeOrder(cookie, {
      items: [{ productId: gpuId, quantity: 1 }],
      shipping: { method: 'pickup', recipientName: 'S', phone: '1' },
    });
    expect(created.json().items[0].priceAtPurchase.amount).toBe(54990);

    await database.query('UPDATE products SET price = price * 2 WHERE id = $1', [Number(gpuId)]);

    const after = await app.inject({
      method: 'GET',
      url: `/api/orders/${created.json().id}`,
      headers: { cookie },
    });
    expect(after.json().items[0].priceAtPurchase.amount).toBe(54990);

    const catalog = await app.inject({ method: 'GET', url: `/api/products/${gpuId}` });
    expect(catalog.json().price.amount).toBe(109980);

    await database.query('UPDATE products SET price = 54990 WHERE id = $1', [Number(gpuId)]);
  });
});

describe('atomic write', () => {
  it('rolls the whole order back when writing items fails', async () => {
    const calls = [];
    const failingPool = {
      connect: async () => ({
        query: async (sql) => {
          calls.push(sql.slice(0, 40));
          if (sql.startsWith('INSERT INTO order_items')) {
            throw new Error('boom');
          }
          if (sql.startsWith('INSERT INTO orders')) {
            return { rows: [{ id: 77, created_at: new Date() }] };
          }
          return { rows: [] };
        },
        release: () => {},
      }),
    };

    const { pgDatabase } = await import('../src/db/adapters.js');
    const databaseAdapter = pgDatabase(failingPool);
    await expect(
      databaseAdapter.withTransaction(async (tx) => {
        await tx.query('INSERT INTO orders (user_id) VALUES ($1)', [1]);
        await tx.query('INSERT INTO order_items (order_id) VALUES ($1)', [77]);
      }),
    ).rejects.toThrow('boom');

    expect(calls.some((sql) => sql.startsWith('ROLLBACK'))).toBe(true);
    expect(calls.filter((sql) => sql.startsWith('COMMIT')).length).toBe(0);
  });

  it('writes the order through the real route atomically when items fail', async () => {
    // A stub pool driving the REAL route: session lives, the product is
    // available, the order INSERT succeeds, the items INSERT explodes.
    // A bare-pool implementation without a transaction would leave the
    // order written — the ROLLBACK below proves it did not
    let rolledBack = false;
    let committed = false;
    const client = {
      query: async (sql) => {
        if (sql.includes('FROM sessions')) {
          return { rows: [{ user_id: 42 }] };
        }
        if (sql.includes('FROM products WHERE id = ANY')) {
          return { rows: [{ id: 1, name: 'Product', price: 5000, available: true }] };
        }
        if (sql.startsWith('INSERT INTO orders')) {
          return { rows: [{ id: 9, created_at: new Date('2026-12-11T12:00:00Z') }] };
        }
        if (sql.startsWith('INSERT INTO order_items')) {
          throw new Error('items write failed');
        }
        if (sql.startsWith('ROLLBACK')) {
          rolledBack = true;
          return { rows: [] };
        }
        if (sql.startsWith('COMMIT')) {
          committed = true;
          return { rows: [] };
        }
        if (sql.startsWith('BEGIN')) {
          return { rows: [] };
        }
        throw new Error(`unexpected query in atomic probe: ${sql.slice(0, 60)}`);
      },
      release: () => {},
    };
    const atomicPool = {
      query: client.query,
      connect: async () => client,
    };

    const routeApp = createApp(atomicPool, { logger: false, publicDir: staticDir.dir });

    const response = await routeApp.inject({
      method: 'POST',
      url: '/api/orders',
      headers: { cookie: 'sid=probe-session-token' },
      payload: {
        items: [{ productId: '1', quantity: 1 }],
        shipping: { method: 'pickup', recipientName: 'A', phone: '1' },
      },
    });

    expect(response.statusCode).toBe(500);
    expect(rolledBack).toBe(true);
    expect(committed).toBe(false);

    await routeApp.close();
  });
});

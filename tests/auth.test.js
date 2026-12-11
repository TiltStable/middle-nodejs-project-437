import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PGlite } from '@electric-sql/pglite';

import createApp from '../src/app.js';
import { verifyPassword } from '../src/auth/password.js';
import { pgliteDatabase } from '../src/db/adapters.js';
import { migrate } from '../src/db/migrate.js';
import { SESSION_TTL_MS, findActiveSession } from '../src/auth/sessions.js';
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
  app = createApp(database, { logger: false, publicDir: staticDir.dir });
});

afterAll(async () => {
  await app.close();
  await db.close();
  staticDir.cleanup();
});

// app.inject does not keep cookies: every authorized call passes the saved
// header manually, exactly like the course's curl -b scenario
const sidFrom = (response) => {
  const header = response.headers['set-cookie'];
  const match = /sid=[^;]+/.exec(Array.isArray(header) ? header[0] : header);
  expect(match, 'expected the session cookie to be set').toBeTruthy();
  return match[0];
};

const register = (email, password) =>
  app.inject({
    method: 'POST',
    url: '/api/users',
    payload: { email, password },
  });

describe('POST /api/users (registration)', () => {
  it('answers 201 with User, opens a session, and never exposes the password', async () => {
    const response = await register('ivan@example.com', 'secret1');

    expect(response.statusCode).toBe(201);
    const user = response.json();
    expect(user.email).toBe('ivan@example.com');
    expect(typeof user.id).toBe('string');
    expect(response.body).not.toContain('password');

    const cookie = [].concat(response.headers['set-cookie']).join(';').toLowerCase();
    expect(cookie).toMatch(/httponly/);
    expect(cookie).toMatch(/secure/);
    expect(cookie).toMatch(/samesite=lax/);
    expect(cookie).toMatch(/path=\//);
    expect(cookie).toMatch(/max-age=604800/);

    const stored = await database.query('SELECT password_hash FROM users WHERE email = $1', [
      'ivan@example.com',
    ]);
    expect(stored.rows[0].password_hash).toMatch(/^scrypt:\d+:\d+:\d+:[0-9a-f]+:[0-9a-f]+$/);
    expect(stored.rows[0].password_hash).not.toContain('secret1');

    await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie: sidFrom(response) },
    });
  });

  it('rejects a re-registration on the same email with 409 email-taken', async () => {
    const response = await register('ivan@example.com', 'another-secret');

    expect(response.statusCode).toBe(409);
    expect(response.json().type).toBe('/problems/email-taken');
  });

  it('normalizes email before the uniqueness check and in the answer', async () => {
    const padded = await register(' Ivan@Example.com ', 'secret1');
    expect(padded.statusCode).toBe(409);
    expect(padded.json().type).toBe('/problems/email-taken');

    const upper = await register('BILL@Example.COM', 'secret1');
    expect(upper.statusCode).toBe(201);
    expect(upper.json().email).toBe('bill@example.com');

    await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie: sidFrom(upper) },
    });
  });

  it.each([
    ['non-email address', { email: 'not-an-email', password: 'secret1' }],
    ['too short password', { email: 'form-check@example.com', password: '12345' }],
    ['missing email', { password: 'secret1' }],
    ['missing password', { email: 'form-check@example.com' }],
  ])('rejects invalid form (%s) with 400 validation-error', async (_name, payload) => {
    const response = await app.inject({ method: 'POST', url: '/api/users', payload });

    expect(response.statusCode).toBe(400);
    expect(response.json().type).toBe('/problems/validation-error');
  });

  it('turns a unique-index violation into 409 instead of 500', async () => {
    const fakePool = {
      query: async (sql) => {
        if (sql.includes('FROM users WHERE email')) {
          return { rows: [] };
        }
        if (sql.startsWith('INSERT INTO users')) {
          const err = new Error('duplicate key value violates unique constraint');
          err.code = '23505';
          throw err;
        }
        throw new Error(`unexpected query in race test: ${sql.slice(0, 60)}`);
      },
    };
    const raceApp = createApp(fakePool, { logger: false, publicDir: staticDir.dir });

    const response = await raceApp.inject({
      method: 'POST',
      url: '/api/users',
      payload: { email: 'race@example.com', password: 'secret1' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().type).toBe('/problems/email-taken');

    await raceApp.close();
  });
});

describe('POST /api/session (login)', () => {
  it('fails closed on a corrupted stored hash: accepts no password', async () => {
    // Buffer.from truncates bad hex silently; a 0-length key must never
    // match (timingSafeEqual of two empty buffers would be true)
    expect(await verifyPassword('anything', 'scrypt:16384:8:1:00:xyz')).toBe(false);
    expect(await verifyPassword('anything', 'scrypt:16384:8:1:zz:aabb')).toBe(false);
    expect(await verifyPassword('anything', 'scrypt:16384:8:1:aabb:')).toBe(false);
    // well-formed hex but corrupt cost params: reject without throwing
    expect(
      await verifyPassword('anything', `scrypt:1:1:1:${'a'.repeat(32)}:${'a'.repeat(128)}`),
    ).toBe(false);
    expect(
      await verifyPassword('anything', `scrypt:16384:8:0:${'a'.repeat(32)}:${'a'.repeat(128)}`),
    ).toBe(false);
    expect(await verifyPassword('anything', 'scrypt:oops:8:1:00:00')).toBe(false);
  });

  it('answers 200 with User and a fresh session cookie', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'ivan@example.com', password: 'secret1' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().email).toBe('ivan@example.com');
    expect(typeof response.json().id).toBe('string');
    expect(response.headers['set-cookie']).toBeDefined();
  });

  it('answers 401 invalid-credentials for a wrong password', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'ivan@example.com', password: 'wrong-password' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().type).toBe('/problems/invalid-credentials');
  });

  it('answers the same 401 for an unknown email (no enumeration)', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'ghost@example.com', password: 'secret1' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().type).toBe('/problems/invalid-credentials');
  });
});

describe('session lifecycle (me / logout)', () => {
  it('walks the full course scenario through a cookie-keeping client', async () => {
    const before = await app.inject({ method: 'GET', url: '/api/me' });
    expect(before.statusCode).toBe(401);
    expect(before.json().type).toBe('/problems/unauthorized');

    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'bill@example.com', password: 'secret1' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = sidFrom(login);

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ id: expect.any(String), email: 'bill@example.com' });

    const logout = await app.inject({ method: 'DELETE', url: '/api/session', headers: { cookie } });
    expect(logout.statusCode).toBe(204);

    // the server terminated the session: the saved cookie no longer works
    const after = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(after.statusCode).toBe(401);

    const logoutAgain = await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie },
    });
    expect(logoutAgain.statusCode).toBe(204);
  });

  it('closes a session whose server-side TTL has expired', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'ivan@example.com', password: 'secret1' },
    });
    const cookie = sidFrom(login);
    const token = cookie.slice('sid='.length);

    expect(Date.now() - SESSION_TTL_MS).toBeLessThan(Date.now());
    await database.query(
      `UPDATE sessions SET created_at = now() - ($2::text || ' milliseconds')::interval WHERE id = $1`,
      [token, String(SESSION_TTL_MS + 60_000)],
    );

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);

    const left = await database.query('SELECT count(*)::int AS n FROM sessions WHERE id = $1', [
      token,
    ]);
    expect(left.rows[0].n).toBe(0);
  });

  it('keeps the 401 when expired-session cleanup fails', async () => {
    const flakyDb = {
      query: async (sql) => {
        if (sql.startsWith('SELECT user_id, created_at')) {
          return {
            rows: [{ user_id: 42, created_at: new Date(Date.now() - SESSION_TTL_MS - 1000) }],
          };
        }
        if (sql.startsWith('DELETE FROM sessions')) {
          throw new Error('connection lost');
        }
        throw new Error(`unexpected query: ${sql.slice(0, 50)}`);
      },
    };

    await expect(findActiveSession(flakyDb, 'dead-token')).resolves.toBeNull();
  });

  it('answers 401 before touching the pool when no cookie is present', async () => {
    // Tripwire for the route ordering: even a broken (null) database must
    // answer the canonical anonymous problem
    const stublessApp = createApp(null, { logger: false, publicDir: staticDir.dir });

    const response = await stublessApp.inject({ method: 'GET', url: '/api/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json().type).toBe('/problems/unauthorized');

    await stublessApp.close();
  });
});

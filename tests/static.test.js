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

describe('static frontend and SPA fallback', () => {
  it('throws when the public dir is missing instead of silently degrading', () => {
    expect(() => createApp(null, { logger: false, publicDir: staticDir.dir + '/nope' })).toThrow(
      /publicDir/,
    );
  });

  it('serves index.html at /', async () => {
    const app = createApp(null, { logger: false, publicDir: staticDir.dir });

    const response = await app.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('store');

    await app.close();
  });

  it('serves assets as files, not as the SPA fallback', async () => {
    const app = createApp(null, { logger: false, publicDir: staticDir.dir });

    const response = await app.inject({ method: 'GET', url: '/assets/app.js' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/(text|application)\/javascript/);
    expect(response.body).toContain('console.log');

    await app.close();
  });

  it('answers index.html on a non-API deep link (SPA fallback)', async () => {
    const app = createApp(null, { logger: false, publicDir: staticDir.dir });

    for (const url of ['/cart', '/account', '/products/cool-gpu']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('store');
    }

    await app.close();
  });

  it('answers unknown /api/ paths with a JSON 404 problem, not index.html', async () => {
    const app = createApp(null, { logger: false, publicDir: staticDir.dir });

    const response = await app.inject({ method: 'GET', url: '/api/nothing-here' });

    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.json()).toEqual({
      type: '/problems/not-found',
      title: 'Resource not found',
      status: 404,
    });

    await app.close();
  });

  it('wraps framework errors into the Problem Details envelope', async () => {
    const app = createApp(null, { logger: false, publicDir: staticDir.dir });

    const response = await app.inject({
      method: 'POST',
      url: '/api/nothing-here',
      payload: 'not json at all',
      headers: { 'content-type': 'application/json' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.headers['content-type']).toContain('application/json');
    const body = response.json();
    expect(body.type).toBe('/problems/validation-error');
    expect(body.status).toBe(400);
    expect(typeof body.title).toBe('string');

    await app.close();
  });
});

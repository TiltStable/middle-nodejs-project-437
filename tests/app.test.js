import { describe, expect, it } from 'vitest';

import createApp from '../src/app.js';

describe('health endpoint', () => {
  it('answers 200 with {"status": "ok"} without touching the database', async () => {
    const app = createApp(null, { logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });

    await app.close();
  });

  it('answers without querying the pool even when one is injected', async () => {
    const app = createApp(
      {
        query: async () => {
          throw new Error('health must not query the pool');
        },
      },
      { logger: false },
    );

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });

    await app.close();
  });
});

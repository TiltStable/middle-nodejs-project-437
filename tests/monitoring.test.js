import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { initSpy, captureExceptionSpy } = vi.hoisted(() => ({
  initSpy: vi.fn(),
  captureExceptionSpy: vi.fn(),
}));

vi.mock('@sentry/node', () => ({
  init: initSpy,
  captureException: captureExceptionSpy,
}));

const { initMonitoring, captureMonitoringError, isMonitoringEnabled } =
  await import('../src/lib/monitoring.js');

// The suite must never leak a DSN from a local .env: monitoring starts off
// in every test and is switched on explicitly via initMonitoring({ dsn })
beforeEach(() => {
  delete process.env.MONITORING_DSN;
  initSpy.mockClear();
  captureExceptionSpy.mockClear();
});

describe('initMonitoring', () => {
  it('stays off without MONITORING_DSN: no Sentry.init call', () => {
    expect(initMonitoring()).toBe(false);
    expect(isMonitoringEnabled()).toBe(false);
    expect(initSpy).not.toHaveBeenCalled();
  });

  it('initializes Sentry with the DSN and zero tracing', () => {
    const enabled = initMonitoring({ dsn: 'https://key@example.test/1' });

    expect(enabled).toBe(true);
    expect(isMonitoringEnabled()).toBe(true);
    expect(initSpy).toHaveBeenCalledWith(
      expect.objectContaining({ dsn: 'https://key@example.test/1', tracesSampleRate: 0.0 }),
    );
    expect(initSpy.mock.calls[0][0].beforeSend).toEqual(expect.any(Function));
  });

  it('turns off again when called without a DSN', () => {
    initMonitoring({ dsn: 'https://key@example.test/1' });
    expect(initMonitoring()).toBe(false);
    expect(isMonitoringEnabled()).toBe(false);
  });
});

describe('beforeSend filtering', () => {
  const beforeSend = () => {
    initMonitoring({ dsn: 'https://key@example.test/1' });
    return initSpy.mock.calls[0][0].beforeSend;
  };

  it('drops request data: body and cookies never leave the process', () => {
    const event = {
      request: {
        url: 'https://site.test/api/orders',
        method: 'POST',
        data: { password: 'secret1', items: [{ productId: '1' }] },
        cookies: { sid: 'session-token' },
        headers: { cookie: 'sid=session-token', authorization: 'Basic abc' },
      },
      exception: { values: [{ value: 'boom' }] },
    };

    const filtered = beforeSend()(event);

    expect(filtered.request.data).toBeUndefined();
    expect(filtered.request.cookies).toBeUndefined();
    expect(filtered.request.headers).toBeUndefined();
    expect(filtered.request.url).toBe('https://site.test/api/orders');
    expect(filtered.request.method).toBe('POST');
  });

  it('redacts postgres connection strings in exception values and extra', () => {
    const event = {
      exception: {
        values: [
          { value: 'connect ECONNREFUSED postgres://postgres:password@dpg-host/db' },
          { value: 'plain failure' },
        ],
      },
      extra: {
        target: 'postgres://postgres:password@dpg-host/db',
        note: 'unrelated',
      },
    };

    const filtered = beforeSend()(event);

    // the credentials are gone, the marker explains why the value changed
    expect(filtered.exception.values[0].value).not.toContain('password@dpg-host');
    expect(filtered.exception.values[0].value).toContain('postgres://[redacted]');
    expect(filtered.exception.values[1].value).toBe('plain failure');
    expect(filtered.extra.target).not.toContain('password@dpg-host');
    expect(filtered.extra.target).toContain('postgres://[redacted]');
    expect(filtered.extra.note).toBe('unrelated');
  });

  it('keeps events without request or exception blocks', () => {
    const event = { message: 'structured log' };

    expect(beforeSend()(event)).toEqual(event);
  });

  it('strips the query string from the request context copy of the url', () => {
    const event = {
      contexts: { request: { url: '/api/products?token=SECRET123&page=2', method: 'GET' } },
    };

    const filtered = beforeSend()(event);

    expect(filtered.contexts.request.url).toBe('/api/products');
    expect(JSON.stringify(filtered)).not.toContain('SECRET123');
  });

  it('redacts connection strings in breadcrumbs too', () => {
    const event = {
      breadcrumbs: [
        {
          category: 'console',
          message: 'auth failed against postgres://postgres:password@dpg-host/db',
        },
        { category: 'console', message: 'harmless line' },
      ],
    };

    const filtered = beforeSend()(event);

    expect(filtered.breadcrumbs[0].message).toContain('postgres://[redacted]');
    expect(filtered.breadcrumbs[0].message).not.toContain('password@dpg-host');
    expect(filtered.breadcrumbs[1].message).toBe('harmless line');
  });

  it('never throws on exotic events: the filter failing keeps the event flowing', () => {
    const bs = beforeSend();
    const exotic = { exception: { values: 'not-an-array' }, breadcrumbs: 'also-wrong', request: 7 };

    expect(() => bs(exotic)).not.toThrow();
    expect(bs(exotic)).toBe(exotic);
  });
});

describe('captureMonitoringError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does nothing while monitoring is off', () => {
    initMonitoring();

    expect(captureMonitoringError(new Error('x'), { url: '/api/boom', method: 'GET' })).toBe(false);
    expect(captureExceptionSpy).not.toHaveBeenCalled();
  });

  it('forwards the error once with url and method context when on', () => {
    initMonitoring({ dsn: 'https://key@example.test/1' });
    const error = new Error('boom');

    expect(captureMonitoringError(error, { url: '/api/boom', method: 'GET' })).toBe(true);
    expect(captureExceptionSpy).toHaveBeenCalledTimes(1);
    expect(captureExceptionSpy).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        contexts: { request: { url: '/api/boom', method: 'GET' } },
      }),
    );
  });
});

describe('integration with the error handler', () => {
  let staticDir;
  let app;

  const buildApp = async () => {
    const { PGlite } = await import('@electric-sql/pglite');
    const pgliteDatabase = (await import('../src/db/adapters.js')).pgliteDatabase;
    const { migrate } = await import('../src/db/migrate.js');
    const { createStaticDirFixture } = await import('./helpers.js');
    const createApp = (await import('../src/app.js')).default;

    staticDir = createStaticDirFixture();
    const db = new PGlite();
    const database = pgliteDatabase(db);
    await migrate(database);
    app = createApp(database, { logger: false, publicDir: staticDir.dir });
    return app;
  };

  beforeEach(async () => {
    await buildApp();
    initMonitoring({ dsn: 'https://key@example.test/1' });
  });

  afterEach(async () => {
    await app.close();
    staticDir.cleanup();
    initMonitoring();
  });

  it('captures a 500 from a throwing route exactly once with request context', async () => {
    app.get('/api/boom-test', async () => {
      throw new Error('exploded');
    });

    const response = await app.inject({ method: 'GET', url: '/api/boom-test' });

    expect(response.statusCode).toBe(500);
    expect(captureExceptionSpy).toHaveBeenCalledTimes(1);
    expect(captureExceptionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'exploded' }),
      expect.objectContaining({ contexts: { request: { url: '/api/boom-test', method: 'GET' } } }),
    );
  });

  it('never captures 4xx responses: they are normal API operation', async () => {
    await app.inject({ method: 'GET', url: '/api/products/999999' });
    await app.inject({ method: 'GET', url: '/api/me' });
    await app.inject({ method: 'GET', url: '/api/products?priceMin=abc' });

    expect(captureExceptionSpy).not.toHaveBeenCalled();
  });
});

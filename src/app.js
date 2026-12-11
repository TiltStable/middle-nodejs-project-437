import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

import { notFoundProblem, registerErrorHandler } from './errors.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCatalogRoutes } from './routes/catalog.js';
import { registerOrdersRoutes } from './routes/orders.js';

// The app is assembled by a factory, not at module level: tests can build it
// with a different pool-like handle (a pg.Pool in production, a PGlite
// adapter in tests, or none at all) and importing the module never opens
// connections
export default (pool, options = {}) => {
  const publicDir = options.publicDir ?? path.resolve(import.meta.dirname, '../public');
  // Fail fast: @fastify/static only warns about a missing root, and without
  // the built frontend every page would silently degrade
  if (!existsSync(publicDir) || !statSync(publicDir).isDirectory()) {
    throw new Error(
      `publicDir does not exist or is not a directory: ${publicDir}. Run "npm run build" first.`,
    );
  }

  const app = Fastify({ logger: true, ...options });

  // The session cookie is an opaque 256-bit random token, so it needs no
  // signature and the plugin needs no secret: the app starts without one
  app.register(cookie);

  app.register(fastifyStatic, { root: publicDir });

  app.get('/api/health', async () => ({ status: 'ok' }));

  // TEMPORARY monitoring probe (removed right after the collector check):
  // the demo-credentials conn string must appear as postgres://[redacted]
  // in the collector event, with no raw 'password@dpg-host' left anywhere
  app.get('/api/boom-monitoring-probe', async () => {
    throw new Error(
      'PROBE-BOOM-4578: DB postgres://postgres:password@dpg-host/probe_db creds must be redacted',
    );
  });

  registerCatalogRoutes(app, pool);
  registerAuthRoutes(app, pool);
  registerOrdersRoutes(app, pool);

  registerErrorHandler(app);

  // Runs after neither the route tree nor the static plugin matched: a
  // non-API path is a deep link into the SPA, an API path is a contract
  // miss and must answer JSON, not index.html
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      reply.code(404).send(notFoundProblem().problem);

      return;
    }

    reply.sendFile('index.html');
  });

  return app;
};

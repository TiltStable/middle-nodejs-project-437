import Fastify from 'fastify';

// The app is assembled by a factory, not at module level: tests can build it
// with a different pool (or none at all) and importing the module never
// opens connections
export default (pool, options = {}) => {
  const app = Fastify({ logger: true, ...options });

  app.get('/api/health', async () => ({ status: 'ok' }));

  return app;
};

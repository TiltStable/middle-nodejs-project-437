import { notFoundProblem, unauthorizedProblem } from '../errors.js';
import { promos, products } from '../stubs.js';

export const registerCatalogRoutes = (app, pool) => {
  // Categories live in the database and are seeded at startup. Row ids are
  // serial integers; the contract exposes strings, and coercion happens
  // here — in the single place that builds the response
  app.get('/api/categories', async () => {
    const { rows } = await pool.query('SELECT id, slug, name FROM categories ORDER BY id');
    return rows.map((row) => ({ id: String(row.id), slug: row.slug, name: row.name }));
  });

  app.get('/api/products', async () => ({
    items: products,
    meta: { page: 1, perPage: 6, total: products.length, totalPages: 1 },
  }));

  app.get('/api/promos', async () => promos);

  app.get('/api/products/:productId', async (request) => {
    const product = products.find((item) => item.id === request.params.productId);
    if (!product) {
      throw notFoundProblem();
    }
    return product;
  });

  // No auth yet: an anonymous visitor is always unauthorized. A 200 with an
  // empty body would leave the frontend stuck in its loading state
  app.get('/api/me', async () => {
    throw unauthorizedProblem();
  });
};

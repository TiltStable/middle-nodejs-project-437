import { notFoundProblem, unauthorizedProblem } from '../errors.js';
import { categories, promos, products } from '../stubs.js';

// Catalog stubs: hardcoded lists shaped exactly like the contract. The
// database step swaps these reads for queries
export const registerCatalogRoutes = (app) => {
  app.get('/api/categories', async () => categories);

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

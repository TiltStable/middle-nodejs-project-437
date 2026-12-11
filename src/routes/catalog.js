import { notFoundProblem } from '../errors.js';

const CURRENCY = 'RUB';
const INT32_MAX = 2147483647;

// The contract declares int32 for price/page parameters: without the
// ceiling Ajv would pass 2147483648 to PostgreSQL and overflow the column
const productsQuerySchema = {
  type: 'object',
  properties: {
    category: { type: 'string' },
    q: { type: 'string' },
    priceMin: { type: 'integer', maximum: INT32_MAX },
    priceMax: { type: 'integer', maximum: INT32_MAX },
    available: { type: 'boolean' },
    page: { type: 'integer', minimum: 1, maximum: INT32_MAX },
    perPage: { type: 'integer', minimum: 1, maximum: 48 },
  },
};

// An empty value means "no filter" (the course: category= shows up in
// URLs even though the frontend does not send empty fields itself)
const stripEmptyQueryValues = async (request) => {
  const query = request.query;
  if (query && typeof query === 'object') {
    for (const key of Object.keys(query)) {
      if (query[key] === '') {
        delete query[key];
      }
    }
  }
};

const buildProductConditions = (query) => {
  const conditions = [];
  const params = [];
  const bind = (value) => `$${params.push(value)}`;

  if (query.category !== undefined) {
    conditions.push(`c.slug = ${bind(query.category)}`);
  }
  if (query.q !== undefined) {
    // Course-standard substring search; % and _ inside q match wider than
    // a literal — accepted as-is
    conditions.push(`p.name ILIKE '%' || ${bind(query.q)} || '%'`);
  }
  if (query.priceMin !== undefined) {
    conditions.push(`p.price >= ${bind(query.priceMin)}`);
  }
  if (query.priceMax !== undefined) {
    conditions.push(`p.price <= ${bind(query.priceMax)}`);
  }
  if (query.available !== undefined) {
    conditions.push(`p.available = ${bind(query.available)}`);
  }
  return {
    where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
};

const toProduct = (row) => ({
  id: String(row.id),
  slug: row.slug,
  name: row.name,
  description: row.description,
  price: { amount: row.price, currency: CURRENCY },
  categoryId: String(row.category_id),
  // A missing image is field-absent: an empty string would render a
  // broken <img> on the frontend, so empty (and NULL) both mean "absent"
  ...(row.image_url ? { imageUrl: row.image_url } : {}),
  available: row.available,
});

export const registerCatalogRoutes = (app, pool) => {
  // Categories live in the database and are seeded at startup. Row ids are
  // serial integers; the contract exposes strings, and coercion happens
  // here — in the single place that builds the response
  app.get('/api/categories', async () => {
    const { rows } = await pool.query('SELECT id, slug, name FROM categories ORDER BY id');
    return rows.map((row) => ({ id: String(row.id), slug: row.slug, name: row.name }));
  });

  // Filtering, search and pagination all happen on the server: the
  // frontend renders exactly what arrived, so total must reflect the same
  // conditions as the page
  app.get(
    '/api/products',
    { preValidation: stripEmptyQueryValues, schema: { querystring: productsQuerySchema } },
    async (request) => {
      const page = request.query.page ?? 1;
      const perPage = request.query.perPage ?? 6;
      const { where, params } = buildProductConditions(request.query);

      // count(*) is bigint for the driver: ::int keeps meta.total a number
      const counted = await pool.query(
        `SELECT count(*)::int AS total
         FROM products p JOIN categories c ON c.id = p.category_id ${where}`,
        params,
      );
      const total = counted.rows[0].total;

      // LIMIT/OFFSET placeholders come after the WHERE ones, so the params
      // array stays aligned
      const limit = `$${params.length + 1}`;
      const offset = `$${params.length + 2}`;
      const listed = await pool.query(
        `SELECT p.id, p.slug, p.name, p.description, p.price, p.category_id, p.image_url, p.available
         FROM products p JOIN categories c ON c.id = p.category_id ${where}
         ORDER BY p.id
         LIMIT ${limit} OFFSET ${offset}`,
        [...params, perPage, (page - 1) * perPage],
      );

      return {
        items: listed.rows.map(toProduct),
        meta: { page, perPage, total, totalPages: Math.ceil(total / perPage) },
      };
    },
  );

  // A non-numeric or int32-overflowing id answers 404 before the query:
  // PostgreSQL would raise a 500 on both
  app.get('/api/products/:productId', async (request) => {
    const productId = parseProductId(request.params.productId);
    if (productId === null) {
      throw notFoundProblem();
    }

    const found = await pool.query(
      'SELECT id, slug, name, description, price, category_id, image_url, available FROM products WHERE id = $1',
      [productId],
    );
    if (found.rows.length === 0) {
      throw notFoundProblem();
    }
    return toProduct(found.rows[0]);
  });

  app.get('/api/promos', async () => {
    const { rows } = await pool.query(
      // pb.id must be aliased: both tables name their key "id", and the
      // row object is keyed by column name — the later column would
      // silently overwrite the promo id with the product id
      `SELECT pb.id AS promo_id, pb.title, pb.text,
              pr.id, pr.slug, pr.name, pr.description, pr.price,
              pr.category_id, pr.image_url, pr.available
       FROM promo_blocks pb
       JOIN products pr ON pr.id = pb.product_id
       ORDER BY pb.id`,
    );
    return rows.map((row) => ({
      id: String(row.promo_id),
      title: row.title,
      text: row.text,
      product: toProduct(row),
    }));
  });
};

// A non-numeric or int32-overflowing identifier cannot match a row: it
// answers 404 on the spot instead of a PostgreSQL 500
const parseProductId = (raw) => {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return id >= 1 && id <= INT32_MAX ? id : null;
};

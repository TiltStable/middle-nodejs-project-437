import { pgDatabase } from '../db/adapters.js';
import { findActiveSession } from '../auth/sessions.js';
import {
  addressRequiredProblem,
  notFoundProblem,
  unauthorizedProblem,
  unavailableItemsProblem,
  validationProblem,
} from '../errors.js';

const CURRENCY = 'RUB';
const INT32_MAX = 2147483647;
const COOKIE_NAME = 'sid';
// Same constant as in routes/auth.js; duplicated on purpose — exporting it
// would couple the two route modules for a single literal

// Authorization happens BEFORE the form check (preValidation precedes
// schema validation): the endpoint is authorized-only, so an anonymous
// request answers 401 even when the body is also broken
const parseProductId = (raw) => {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return id >= 1 && id <= INT32_MAX ? id : null;
};

const orderSchema = {
  type: 'object',
  required: ['items', 'shipping'],
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['productId', 'quantity'],
        properties: {
          productId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1, maximum: 99 },
        },
      },
    },
    shipping: {
      type: 'object',
      required: ['method', 'recipientName', 'phone'],
      properties: {
        method: { type: 'string' },
        recipientName: { type: 'string' },
        phone: { type: 'string' },
        address: { type: 'string' },
      },
    },
  },
};

// Cart duplicates are one product added twice: quantities sum up, keyed by
// the canonical numeric id so '1' and '01' do not slip past the merge. A
// sum outside 1..99 would hit the database CHECK as a 500, so it is
// rejected here as a validation problem
const mergeItems = (items) => {
  const merged = new Map();
  for (const item of items) {
    const key = parseProductId(item.productId) ?? item.productId;
    const previous = merged.get(key) ?? { rawId: item.productId, quantity: 0 };
    merged.set(key, { rawId: previous.rawId, quantity: previous.quantity + item.quantity });
  }
  return [...merged.values()].map(({ rawId, quantity }) => [rawId, quantity]);
};

const toOrderItem = (row) => ({
  productId: String(row.product_id),
  productName: row.product_name,
  priceAtPurchase: { amount: row.unit_price, currency: CURRENCY },
  quantity: row.quantity,
});

const toShipping = (row) => ({
  method: row.shipping_method,
  recipientName: row.recipient_name,
  phone: row.recipient_phone,
  ...(row.address !== null && row.address !== '' ? { address: row.address } : {}),
});

const toOrder = (row, items) => ({
  id: String(row.id),
  status: row.status,
  items,
  shipping: toShipping(row),
  total: { amount: row.total, currency: CURRENCY },
  createdAt: new Date(row.created_at).toISOString(),
});

export const registerOrdersRoutes = (app, pool) => {
  // Production hands over a raw pg.Pool (wrapped lazily to get
  // transactions), tests hand over an adapter that already has
  // withTransaction. Routes that only read the session (all of them, for
  // anonymous callers) never touch the pool, so a null pool — the pattern
  // "broken database must still answer 401" — stays harmless here
  let database = null;
  const withDatabase = () => {
    if (database === null) {
      database =
        pool !== null && typeof pool.withTransaction === 'function' ? pool : pgDatabase(pool);
    }
    return database;
  };

  // Closes over the pool: the hook runs per request and must not depend on
  // instance decorations
  const requireUserId = async (request) => {
    const token = request.cookies[COOKIE_NAME];
    if (token) {
      const userId = await findActiveSession(pool, token);
      if (userId !== null) {
        request.userId = userId;
        return;
      }
    }
    throw unauthorizedProblem();
  };

  // The server never trusts the client: the request carries only product
  // ids and quantities. Prices and the total come from the database, and
  // every problematic position is collected at once — the shopper should
  // see the full list of what to remove, not one item per retry
  app.post(
    '/api/orders',
    { preValidation: requireUserId, schema: { body: orderSchema } },
    async (request, reply) => {
      const { items, shipping } = request.body;

      if (shipping.method === 'delivery' && !(shipping.address && shipping.address.trim())) {
        throw addressRequiredProblem();
      }

      const merged = mergeItems(items);
      for (const [productId, quantity] of merged) {
        // the shape only validates each line separately: a product added
        // twice must not sneak a summed quantity past the database CHECK
        if (quantity < 1 || quantity > 99) {
          throw validationProblem(`Quantity for product ${productId} must be between 1 and 99`);
        }
      }

      const productIds = merged.map(([productId]) => parseProductId(productId));
      const found = await pool.query(
        'SELECT id, name, price, available FROM products WHERE id = ANY($1)',
        [productIds.filter((id) => id !== null)],
      );
      const byId = new Map(found.rows.map((row) => [row.id, row]));

      const unavailable = [];
      const positions = [];
      for (const [productId, quantity] of merged) {
        const parsed = parseProductId(productId);
        const product = parsed !== null ? byId.get(parsed) : undefined;
        if (!product || !product.available) {
          unavailable.push(productId);
          continue;
        }
        positions.push({ id: parsed, name: product.name, price: product.price, quantity });
      }
      if (unavailable.length > 0) {
        throw unavailableItemsProblem(unavailable);
      }

      // total is a database fact: prices come from the SELECT above, the
      // client's money fields were never read
      const total = positions.reduce(
        (sum, position) => sum + position.price * position.quantity,
        0,
      );

      const created = await withDatabase().withTransaction(async (tx) => {
        const inserted = await tx.query(
          `INSERT INTO orders (user_id, shipping_method, recipient_name, recipient_phone, address, total)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, created_at`,
          [
            request.userId,
            shipping.method,
            shipping.recipientName,
            shipping.phone,
            // whitespace-only address is the same as none: the POST reply
            // and the cabinet view must not disagree about it
            shipping.address && shipping.address.trim() ? shipping.address : null,
            total,
          ],
        );
        const order = inserted.rows[0];

        const values = positions
          .map((_, index) => {
            const base = index * 5;
            return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`;
          })
          .join(', ');
        const params = positions.flatMap((position) => [
          order.id,
          position.id,
          position.name,
          position.price,
          position.quantity,
        ]);
        await tx.query(
          `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
           VALUES ${values}`,
          params,
        );
        return order;
      });

      return reply.code(201).send({
        id: String(created.id),
        status: 'paid',
        items: positions.map((position) => ({
          productId: String(position.id),
          productName: position.name,
          priceAtPurchase: { amount: position.price, currency: CURRENCY },
          quantity: position.quantity,
        })),
        shipping: {
          method: shipping.method,
          recipientName: shipping.recipientName,
          phone: shipping.phone,
          ...(shipping.address && shipping.address.trim() ? { address: shipping.address } : {}),
        },
        total: { amount: total, currency: CURRENCY },
        createdAt: new Date(created.created_at).toISOString(),
      });
    },
  );

  // Isolation lives in the query itself: a foreign order is unreachable,
  // not filtered after the fact
  app.get('/api/orders', { preValidation: requireUserId }, async (request) => {
    const orders = await pool.query(
      `SELECT id, status, shipping_method, recipient_name, recipient_phone, address, total, created_at
       FROM orders WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [request.userId],
    );
    const items = await pool.query(
      'SELECT order_id, product_id, product_name, unit_price, quantity FROM order_items WHERE order_id = ANY($1) ORDER BY id',
      [orders.rows.map((row) => row.id)],
    );

    return orders.rows.map((row) =>
      toOrder(row, items.rows.filter((item) => item.order_id === row.id).map(toOrderItem)),
    );
  });

  app.get('/api/orders/:orderId', { preValidation: requireUserId }, async (request) => {
    const raw = request.params.orderId;
    if (!/^\d+$/.test(raw) || Number(raw) > INT32_MAX || Number(raw) < 1) {
      throw notFoundProblem();
    }

    const found = await pool.query(
      `SELECT id, status, shipping_method, recipient_name, recipient_phone, address, total, created_at
       FROM orders WHERE id = $1 AND user_id = $2`,
      [Number(raw), request.userId],
    );
    if (found.rows.length === 0) {
      throw notFoundProblem();
    }

    const items = await pool.query(
      'SELECT product_id, product_name, unit_price, quantity FROM order_items WHERE order_id = $1 ORDER BY id',
      [Number(raw)],
    );
    return toOrder(found.rows[0], items.rows.map(toOrderItem));
  });
};

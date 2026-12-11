import { categories, products, promos } from './catalog-data.js';

// Idempotent catalog seeding: unique slug + conflict-ignoring insert, so
// every startup (or manual run) can re-execute it without duplicates.
// Runs inside a transaction — a mid-way failure leaves no partial catalog.
// Users and orders are deliberately NOT seeded: they only come from
// registration and checkout.
export const seedCatalog = async (database) => {
  await database.withTransaction(async (tx) => {
    for (const category of categories) {
      await tx.query(
        'INSERT INTO categories (slug, name) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING',
        [category.slug, category.name],
      );
    }

    // Resolve the serial category id by slug: data references categories by
    // slug, the table does it by id
    const categoryIds = new Map();
    for (const category of categories) {
      const { rows } = await tx.query('SELECT id FROM categories WHERE slug = $1', [category.slug]);
      if (rows.length === 0) {
        throw new Error(`category "${category.slug}" missing after conflict-ignored insert`);
      }
      categoryIds.set(category.slug, rows[0].id);
    }

    for (const product of products) {
      await tx.query(
        `INSERT INTO products (slug, name, description, price, category_id, image_url, available)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (slug) DO NOTHING`,
        [
          product.slug,
          product.name,
          product.description,
          product.price,
          categoryIds.get(product.categorySlug),
          product.imageUrl,
          product.available,
        ],
      );
    }

    const productIds = new Map();
    for (const product of products) {
      const { rows } = await tx.query('SELECT id FROM products WHERE slug = $1', [product.slug]);
      if (rows.length === 0) {
        throw new Error(`product "${product.slug}" missing after conflict-ignored insert`);
      }
      productIds.set(product.slug, rows[0].id);
    }

    for (const promo of promos) {
      await tx.query(
        `INSERT INTO promo_blocks (title, text, product_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (title) DO NOTHING`,
        [promo.title, promo.text, productIds.get(promo.productSlug)],
      );
    }
  });
};

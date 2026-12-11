-- One product can star in at most one promo block: a duplicate would make
-- two banners compete for the same card. The unique index also gives the
-- seed its idempotency anchor (conflict-ignoring insert by product)
CREATE UNIQUE INDEX promo_blocks_product_id_idx ON promo_blocks (product_id);

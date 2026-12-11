-- Schema for the whole store domain: catalog, users, orders.
-- Ids are serial integers; the API maps them to strings in one place
-- (the route that builds the response). Money is integer rubles.

CREATE TABLE categories (
  id serial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL
);

CREATE TABLE products (
  id serial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL,
  price integer NOT NULL CHECK (price > 0),
  category_id integer NOT NULL REFERENCES categories (id),
  -- NULL means the frontend draws a placeholder; an empty string would
  -- render a broken image instead
  image_url text,
  available boolean NOT NULL DEFAULT true
);

CREATE TABLE promo_blocks (
  id serial PRIMARY KEY,
  title text NOT NULL UNIQUE,
  text text NOT NULL,
  product_id integer NOT NULL REFERENCES products (id)
);

CREATE TABLE users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);

-- An order is immutable history: it is paid at creation and never changes
-- status, so the CHECK keeps the domain honest
CREATE TABLE orders (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id),
  status text NOT NULL DEFAULT 'paid' CHECK (status = 'paid'),
  shipping_method text NOT NULL,
  recipient_name text NOT NULL,
  recipient_phone text NOT NULL,
  -- pickup needs no address; delivery does (enforced by the route)
  address text,
  total integer NOT NULL CHECK (total > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Snapshot rows: name and price are copied at purchase time, so an old
-- order stays readable even if the product later disappears from the
-- catalog — hence product_id deliberately has no foreign key
CREATE TABLE order_items (
  id serial PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id integer NOT NULL,
  product_name text NOT NULL,
  unit_price integer NOT NULL CHECK (unit_price > 0),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99)
);

CREATE INDEX products_category_id_idx ON products (category_id);
CREATE INDEX products_price_idx ON products (price);
CREATE INDEX orders_user_id_idx ON orders (user_id);
CREATE INDEX order_items_order_id_idx ON order_items (order_id);

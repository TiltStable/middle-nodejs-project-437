-- Server-side sessions: the cookie carries an opaque random token, the
-- row is the source of truth. The token cannot be guessed or forged, so
-- the cookie needs no signature. created_at is the server-checked TTL
-- (cookie Max-Age only tells the browser when to forget it)
CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

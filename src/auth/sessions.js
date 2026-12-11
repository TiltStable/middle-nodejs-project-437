import { randomBytes } from 'node:crypto';

// A week of inactivity: the server checks this on every session lookup,
// because the cookie Max-Age constrains only the browser
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_MAX_AGE = SESSION_TTL_MS / 1000;

// The token is the only credential inside the cookie: 256 bits of
// randomness make guessing and forging infeasible, so no signing
export const createSession = async (db, userId) => {
  const token = randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions (id, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
};

// Returns the user id for a live session, or null for an unknown and for
// an expired one — the expired row is removed on the spot. The removal is
// only hygiene: the session is already known to be expired, so a failing
// cleanup must not turn the client's 401 into a 500
export const findActiveSession = async (db, token) => {
  const { rows } = await db.query('SELECT user_id, created_at FROM sessions WHERE id = $1', [
    token,
  ]);
  if (rows.length === 0) {
    return null;
  }
  const { user_id: userId, created_at: createdAt } = rows[0];
  if (Date.now() - new Date(createdAt).getTime() > SESSION_TTL_MS) {
    try {
      await db.query('DELETE FROM sessions WHERE id = $1', [token]);
    } catch (err) {
      console.warn(`failed to clean up expired session ${token.slice(0, 8)}…:`, err.message);
    }
    return null;
  }
  return userId;
};

export const deleteSession = async (db, token) => {
  await db.query('DELETE FROM sessions WHERE id = $1', [token]);
};

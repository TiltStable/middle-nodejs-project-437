import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  SESSION_COOKIE_MAX_AGE,
  createSession,
  deleteSession,
  findActiveSession,
} from '../auth/sessions.js';
import { emailTakenProblem, invalidCredentialsProblem, unauthorizedProblem } from '../errors.js';

const COOKIE_NAME = 'sid';

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: SESSION_COOKIE_MAX_AGE,
};

// The form the contract calls Credentials; format/minLength are the
// structural (400) checks. Normalization runs BEFORE validation in
// preValidation, so " Ivan@Example.com " passes
const credentialsSchema = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string', minLength: 6 },
  },
};

const openSession = async (reply, db, userId) => {
  const token = await createSession(db, userId);
  reply.setCookie(COOKIE_NAME, token, cookieOptions);
};

const setSessionReply = (reply, user) =>
  reply.code(200).send({ id: String(user.id), email: user.email });

export const registerAuthRoutes = (app, pool) => {
  // Structural form checks answer 400 validation-error; the DB is not
  // touched at this stage (course: do not mix "short password" and "taken
  // email" into one response)
  const credentialsPreValidation = async (request) => {
    const body = request.body;
    if (body && typeof body === 'object' && typeof body.email === 'string') {
      body.email = body.email.trim().toLowerCase();
    }
  };

  // Registration: pre-check gives the fast friendly 409, the UNIQUE index
  // is the real guarantee — a concurrent insert losing the race becomes
  // the same 409 instead of a 500
  app.post(
    '/api/users',
    { preValidation: credentialsPreValidation, schema: { body: credentialsSchema } },
    async (request, reply) => {
      const { email, password } = request.body;

      const existing = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
      if (existing.rows.length > 0) {
        throw emailTakenProblem();
      }

      let user;
      try {
        const passwordHash = await hashPassword(password);
        const inserted = await pool.query(
          'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
          [email, passwordHash],
        );
        user = inserted.rows[0];
      } catch (err) {
        if (err.code === '23505') {
          throw emailTakenProblem();
        }
        throw err;
      }

      // The user INSERT and the session INSERT are deliberately not in one
      // transaction: a failure between them leaves an orphan user (loud
      // 500, email stays taken), but login with the chosen password still
      // works — accepted for the course scope
      await openSession(reply, pool, user.id);
      return reply.code(201).send({ id: String(user.id), email: user.email });
    },
  );

  // Login: unknown email and wrong password answer identically (401), and
  // the unknown-email path burns a scrypt round so timing cannot tell them
  // apart either
  app.post(
    '/api/session',
    { preValidation: credentialsPreValidation, schema: { body: credentialsSchema } },
    async (request, reply) => {
      const { email, password } = request.body;

      const found = await pool.query(
        'SELECT id, email, password_hash FROM users WHERE email = $1',
        [email],
      );
      if (found.rows.length === 0) {
        await hashPassword(password);
        throw invalidCredentialsProblem();
      }

      const user = found.rows[0];
      const valid = await verifyPassword(password, user.password_hash);
      if (!valid) {
        throw invalidCredentialsProblem();
      }

      await openSession(reply, pool, user.id);
      return setSessionReply(reply, user);
    },
  );

  // Logout is idempotent: no cookie, unknown or expired session — the
  // answer is still 204 and the browser keeps no cookie
  app.delete('/api/session', async (request, reply) => {
    const token = request.cookies[COOKIE_NAME];
    if (token) {
      await deleteSession(pool, token);
    }
    return reply.clearCookie(COOKIE_NAME, { path: '/' }).code(204).send();
  });

  // me is the frontend's single source of truth about the login state.
  // The cookie check comes before any pool access, so even a broken
  // database answers 401 to an anonymous visitor
  app.get('/api/me', async (request, reply) => {
    const token = request.cookies[COOKIE_NAME];
    if (!token) {
      throw unauthorizedProblem();
    }

    const userId = await findActiveSession(pool, token);
    if (userId === null) {
      throw unauthorizedProblem();
    }

    const found = await pool.query('SELECT id, email FROM users WHERE id = $1', [userId]);
    if (found.rows.length === 0) {
      throw unauthorizedProblem();
    }

    return setSessionReply(reply, found.rows[0]);
  });
};

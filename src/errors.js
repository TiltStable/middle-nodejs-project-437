// Problem Details (RFC 9457): the single error envelope for the whole app.
// The dictionary is closed — a new case starts with a contract edit.
const PROBLEM_TYPES = {
  validationError: '/problems/validation-error',
  emailTaken: '/problems/email-taken',
  invalidCredentials: '/problems/invalid-credentials',
  notFound: '/problems/not-found',
  unauthorized: '/problems/unauthorized',
  internalError: '/problems/internal-error',
};

// A route-level error carrying its Problem Details payload. instanceof
// routing in the error handler keeps routes declarative: throw and go
export class HttpProblem extends Error {
  constructor(status, type, title, extra = {}) {
    super(title);
    this.statusCode = status;
    this.problem = { status, type, title, ...extra };
  }
}

export const emailTakenProblem = () =>
  new HttpProblem(409, PROBLEM_TYPES.emailTaken, 'Email is already registered');

export const invalidCredentialsProblem = () =>
  new HttpProblem(401, PROBLEM_TYPES.invalidCredentials, 'Invalid email or password');

export const unauthorizedProblem = () =>
  new HttpProblem(401, PROBLEM_TYPES.unauthorized, 'Authentication required');

export const notFoundProblem = () =>
  new HttpProblem(404, PROBLEM_TYPES.notFound, 'Resource not found');

export const problem = (status, type, title, extra = {}) => ({ status, type, title, ...extra });

// Framework-raised 4xx responses (malformed JSON, wrong content type, body
// too large) have no dictionary type of their own — the contract assigns
// them validation-error. 5xx stays for genuinely unexpected failures and
// never leaks its details to the client
export const registerErrorHandler = (app) => {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpProblem) {
      reply.code(error.statusCode).send(error.problem);
      return;
    }

    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error(error);
      reply
        .code(500)
        .send({ status: 500, type: PROBLEM_TYPES.internalError, title: 'Internal Server Error' });
      return;
    }

    request.log.warn({ err: error }, 'client error');
    reply
      .code(status)
      .send(problem(status, PROBLEM_TYPES.validationError, error.message || 'Validation failed'));
  });
};

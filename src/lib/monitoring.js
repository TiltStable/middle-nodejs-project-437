import * as Sentry from '@sentry/node';

// Module-level flag: a single source of truth about whether OUR capture
// path sends events. No DSN → the app runs exactly as before. Note: an
// earlier Sentry.init is not undone by an off-switch — in the app there
// is exactly one init call, only tests re-init with mocks
let enabled = false;

const redactConnectionStrings = (value) =>
  typeof value === 'string'
    ? value.replace(/postgres(ql)?:\/\/\S+/g, 'postgres://[redacted]')
    : value;

// Filtering happens at the SDK boundary, not by hoping secrets stay out:
// request bodies/cookies are attached to events by default, and a
// connection string can surface inside an exception message. If this
// filter ever throws, the SDK silently drops the whole event — the catch
// keeps monitoring alive instead (unfiltered beats blind)
const beforeSend = (event) => {
  try {
    if (event.request) {
      delete event.request.data;
      delete event.request.cookies;
      delete event.request.headers;
    }
    // Query strings carry no secrets today, but a future ?token=... must
    // not leak through the context copy of the url
    if (event.contexts?.request?.url) {
      event.contexts.request.url = redactConnectionStrings(
        event.contexts.request.url.split('?')[0],
      );
    }
    for (const entry of event.exception?.values ?? []) {
      entry.value = redactConnectionStrings(entry.value);
    }
    for (const key of Object.keys(event.extra ?? {})) {
      event.extra[key] = redactConnectionStrings(event.extra[key]);
    }
    // console-integration breadcrumbs would carry a future console.error
    // with secrets verbatim — same redaction applies
    for (const crumb of event.breadcrumbs ?? []) {
      crumb.message = redactConnectionStrings(crumb.message);
    }
    return event;
  } catch (err) {
    console.error('monitoring: beforeSend failed', err);
    return event;
  }
};

// Called once at startup, before routes are registered. Passing no dsn
// (or an empty one) switches our capture path off entirely
export const initMonitoring = (options = {}) => {
  const dsn = options.dsn ?? process.env.MONITORING_DSN;
  enabled = Boolean(dsn);
  if (enabled) {
    Sentry.init({
      dsn,
      // Errors only: performance tracing is out of scope for this project
      tracesSampleRate: 0.0,
      beforeSend,
    });
  }
  return enabled;
};

export const isMonitoringEnabled = () => enabled;

// 5xx-only helper for the error handler: 4xx answers are normal API
// operation and must not flood the collector
export const captureMonitoringError = (error, context = {}) => {
  if (!enabled) {
    return false;
  }
  Sentry.captureException(error, {
    contexts: { request: { url: context.url, method: context.method } },
  });
  return true;
};

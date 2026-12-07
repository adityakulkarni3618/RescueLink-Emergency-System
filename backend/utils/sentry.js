const { APP_MODE } = require('./config');

let sentryInstance = null;
let sentryEnabled = false;

function initSentry() {
  const dsn = (process.env.SENTRY_DSN || '').trim();
  if (!dsn) {
    sentryEnabled = false;
    sentryInstance = null;
    return { enabled: false };
  }

  if (sentryEnabled && sentryInstance) {
    return { enabled: true };
  }

  const Sentry = require('@sentry/node');
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || APP_MODE || process.env.NODE_ENV || 'development',
    tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0.1')
  });

  sentryInstance = Sentry;
  sentryEnabled = true;
  console.log(`[OBSERVABILITY] Sentry initialized for environment=${APP_MODE || process.env.NODE_ENV}`);
  return { enabled: true };
}

function captureException(err, context = {}) {
  if (!sentryEnabled || !sentryInstance || !err) return false;
  sentryInstance.withScope((scope) => {
    Object.entries(context).forEach(([key, value]) => {
      scope.setExtra(key, value);
    });
    sentryInstance.captureException(err);
  });
  return true;
}

function isSentryEnabled() {
  return sentryEnabled;
}

module.exports = {
  initSentry,
  captureException,
  isSentryEnabled
};

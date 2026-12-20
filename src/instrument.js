// Сбор ошибок в Sentry (только если задан SENTRY_DSN). Подключается первым, до express.
if (process.env.SENTRY_DSN) {
  require('@sentry/node').init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    release: process.env.RENDER_GIT_COMMIT || undefined,
    sendDefaultPii: false, // не отправляем IP, cookies и данные форм покупателей
    tracesSampleRate: 0,
  });
}

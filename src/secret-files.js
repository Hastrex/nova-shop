/**
 * Render «Secret Files» лежат в /etc/secrets/<ИМЯ> (и в корне проекта).
 * Если настройку добавили как Secret File, а не как Environment Variable, берём её оттуда.
 * Переменные окружения всегда важнее файлов.
 */
const fs = require('fs');
const path = require('path');

const NAMES = [
  'DATA_DIR', 'BASE_URL', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD',
  'BACKUP_S3_ENDPOINT', 'BACKUP_S3_BUCKET', 'BACKUP_S3_ACCESS_KEY', 'BACKUP_S3_SECRET_KEY', 'BACKUP_S3_REGION',
  'SENTRY_DSN', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'CONTACT_EMAIL',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'PRINTFUL_API_KEY', 'PRINTFUL_STORE_ID',
];
const DIRS = ['/etc/secrets', path.join(__dirname, '..')];

const loaded = [];
for (const name of NAMES) {
  if (process.env[name]) continue;
  for (const dir of DIRS) {
    try {
      const v = fs.readFileSync(path.join(dir, name), 'utf8').trim();
      if (v) { process.env[name] = v; loaded.push(name); break; }
    } catch { /* файла нет */ }
  }
}
if (loaded.length) console.log(`🔐 Настройки из Secret Files: ${loaded.join(', ')}`);

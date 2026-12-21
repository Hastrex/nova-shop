/**
 * Резервные копии базы (SQLite) в S3-совместимое хранилище: Cloudflare R2, Backblaze B2, AWS S3.
 * Включается, когда заданы BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY.
 * Копия делается через 10 минут после запуска и далее каждые BACKUP_INTERVAL_HOURS (24) часа,
 * копии старше BACKUP_KEEP_DAYS (30) дней удаляются.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const PREFIX = (process.env.BACKUP_S3_PREFIX || 'nova-backups/').replace(/^\/+/, '');
const enabled = () => !!(process.env.BACKUP_S3_ENDPOINT && process.env.BACKUP_S3_BUCKET && process.env.BACKUP_S3_ACCESS_KEY && process.env.BACKUP_S3_SECRET_KEY);

let client = null;
function s3() {
  if (!client) {
    const { S3Client } = require('@aws-sdk/client-s3');
    client = new S3Client({
      region: process.env.BACKUP_S3_REGION || 'auto',
      endpoint: process.env.BACKUP_S3_ENDPOINT,
      forcePathStyle: true,
      credentials: { accessKeyId: process.env.BACKUP_S3_ACCESS_KEY, secretAccessKey: process.env.BACKUP_S3_SECRET_KEY },
    });
  }
  return client;
}
const Bucket = () => process.env.BACKUP_S3_BUCKET;

async function listBackups() {
  const { ListObjectsV2Command } = require('@aws-sdk/client-s3');
  const out = [];
  let token;
  do {
    const r = await s3().send(new ListObjectsV2Command({ Bucket: Bucket(), Prefix: PREFIX, ContinuationToken: token }));
    for (const o of r.Contents || []) if (o.Key.endsWith('.db.gz')) out.push(o);
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return out.sort((a, b) => (a.Key < b.Key ? -1 : 1));
}

async function backupNow() {
  const { db, setSetting } = require('./db');
  const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
  const tmp = path.join(os.tmpdir(), `store-backup-${Date.now()}.db`);
  try {
    await db.backup(tmp); // согласованная копия «на ходу», без остановки магазина
    const body = zlib.gzipSync(fs.readFileSync(tmp));
    const key = `${PREFIX}store-${new Date().toISOString().replace(/[:.]/g, '-')}.db.gz`;
    await s3().send(new PutObjectCommand({ Bucket: Bucket(), Key: key, Body: body, ContentType: 'application/gzip' }));
    // Удаляем старые копии
    const keepMs = Number(process.env.BACKUP_KEEP_DAYS || 30) * 864e5;
    const all = await listBackups();
    for (const o of all.slice(0, -3)) { // три последних не трогаем никогда
      if (o.LastModified && Date.now() - new Date(o.LastModified).getTime() > keepMs) {
        await s3().send(new DeleteObjectCommand({ Bucket: Bucket(), Key: o.Key }));
      }
    }
    setSetting('backup_last_ok', `${new Date().toISOString()} ${key} (${Math.round(body.length / 1024)} КБ)`);
    setSetting('backup_last_error', '');
    console.log(`💾 Резервная копия: ${key}`);
    return key;
  } catch (e) {
    try { setSetting('backup_last_error', `${new Date().toISOString()} ${e.message}`); } catch { /* база недоступна */ }
    console.error('Ошибка резервной копии:', e.message);
    try { require('@sentry/node').captureException(e); } catch { /* нет Sentry */ }
    throw e;
  } finally {
    fs.rm(tmp, { force: true }, () => {});
  }
}

/** Скачать последнюю копию в файл (используется при запуске, если база пустая) */
async function restoreLatest(target) {
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const all = await listBackups();
  if (!all.length) return null;
  const last = all[all.length - 1];
  const r = await s3().send(new GetObjectCommand({ Bucket: Bucket(), Key: last.Key }));
  const buf = Buffer.from(await r.Body.transformToByteArray());
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, zlib.gunzipSync(buf));
  return last.Key;
}

function schedule() {
  if (!enabled()) return;
  const every = Math.max(1, Number(process.env.BACKUP_INTERVAL_HOURS || 24)) * 3600e3;
  const run = () => backupNow().catch(() => {});
  setTimeout(run, 10 * 60e3).unref();
  setInterval(run, every).unref();
}

module.exports = { enabled, backupNow, restoreLatest, listBackups, schedule };

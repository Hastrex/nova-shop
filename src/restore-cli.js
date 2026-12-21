// Запускается из server.js до открытия базы: если файла базы нет (новый диск), восстанавливает последнюю резервную копию.
require('dotenv').config();
require('./secret-files');
const path = require('path');
const { restoreLatest } = require('./backup');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
restoreLatest(path.join(dataDir, 'store.db'))
  .then((k) => console.log(k ? `♻️  База восстановлена из резервной копии ${k}` : 'Резервных копий пока нет — начинаем с пустой базы'))
  .catch((e) => { console.error('Не удалось восстановить базу из копии:', e.message); process.exitCode = 1; });

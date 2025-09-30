// db.js — lightweight SQLite wrapper for videos metadata
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const DB_PATH = path.join(__dirname, 'videos.db');

const db = new sqlite3.Database(DB_PATH);

function migrate() {
  const sql = `
    CREATE TABLE IF NOT EXISTS videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      original_name TEXT,
      mime TEXT,
      size INTEGER,
      title TEXT,
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_videos_title ON videos(title);
  `;
  db.exec(sql, (err) => {
    if (err) console.error('Migration error', err);
    else console.log('Database migrated/ready.');
    if (require.main === module) process.exit(err ? 1 : 0);
  });
}

function insertVideo(meta, cb) {
  const sql = `INSERT INTO videos (filename, original_name, mime, size, title, description) VALUES (?,?,?,?,?,?)`;
  db.run(sql, [meta.filename, meta.original_name, meta.mime, meta.size, meta.title || '', meta.description || ''], function (err) {
    cb(err, this ? this.lastID : null);
  });
}

function deleteVideo(id, cb) {
  db.get(`SELECT filename FROM videos WHERE id = ?`, [id], (err, row) => {
    if (err) return cb(err);
    if (!row) return cb(new Error('Not found'));
    db.run(`DELETE FROM videos WHERE id = ?`, [id], function (dErr) {
      cb(dErr, row.filename);
    });
  });
}

function getVideo(id, cb) {
  db.get(`SELECT * FROM videos WHERE id = ?`, [id], cb);
}

function listVideos({ page = 1, limit = 20, q = '' }, cb) {
  page = Math.max(1, parseInt(page));
  limit = Math.max(1, Math.min(100, parseInt(limit)));
  const offset = (page - 1) * limit;
  const params = [];
  let where = '';
  if (q && q.trim()) {
    where = `WHERE title LIKE ? OR description LIKE ? OR original_name LIKE ?`;
    const like = `%${q.trim()}%`;
    params.push(like, like, like);
  }
  const totalSql = `SELECT COUNT(*) as cnt FROM videos ${where}`;
  db.get(totalSql, params, (err, row) => {
    if (err) return cb(err);
    const total = row ? row.cnt : 0;
    const sql = `SELECT * FROM videos ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
    db.all(sql, params.concat([limit, offset]), (err2, rows) => {
      if (err2) return cb(err2);
      cb(null, { total, page, limit, items: rows });
    });
  });
}

module.exports = {
  migrate,
  insertVideo,
  deleteVideo,
  getVideo,
  listVideos,
  dbPath: DB_PATH
};

if (require.main === module) {
  migrate();
}
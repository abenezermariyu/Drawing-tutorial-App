// server.js
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const sanitize = require('sanitize-filename');
const morgan = require('morgan');
const cors = require('cors');

const { migrate, insertVideo, deleteVideo, getVideo, listVideos, dbPath } = require('./db');

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ensure DB exists
migrate();

const app = express();
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());

// Serve frontend
app.use(express.static(path.join(__dirname, 'public')));

// Multer config
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const name = Date.now() + '-' + Math.round(Math.random()*1e9) + '-' + sanitize(file.originalname);
    cb(null, name);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 } // 500MB limit per file (adjust as needed)
});

// API: upload single video
app.post('/api/upload', upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const meta = {
    filename: req.file.filename,
    original_name: req.file.originalname,
    mime: req.file.mimetype,
    size: req.file.size,
    title: req.body.title || req.file.originalname,
    description: req.body.description || ''
  };
  insertVideo(meta, (err, id) => {
    if (err) return res.status(500).json({ error: 'DB error', details: err.message });
    res.json({ ok: true, id, meta });
  });
});

// API: list videos with pagination & search
app.get('/api/videos', (req, res) => {
  const q = req.query.q || '';
  const page = req.query.page || 1;
  const limit = req.query.limit || 20;
  listVideos({ page, limit, q }, (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(result);
  });
});

// API: get single metadata
app.get('/api/videos/:id', (req, res) => {
  const id = parseInt(req.params.id);
  getVideo(id, (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  });
});

// API: delete video (DB + file)
app.delete('/api/videos/:id', (req, res) => {
  const id = parseInt(req.params.id);
  deleteVideo(id, (err, filename) => {
    if (err) return res.status(500).json({ error: err.message });
    const p = path.join(UPLOAD_DIR, filename);
    fs.unlink(p, (uErr) => {
      if (uErr) {
        // file might be missing — log and continue
        console.error('unlink error', uErr);
      }
      res.json({ ok: true });
    });
  });
});

// Video streaming route with Range support
app.get('/videos/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const filePath = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(filePath)) return res.status(404).end('Not found');

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  const contentType = getMimeTypeByName(filename);

  if (range) {
    // example: "bytes=0-"
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (isNaN(start) || isNaN(end) || start > end) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = (end - start) + 1;
    const file = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    file.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes'
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

function getMimeTypeByName(name) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.ogg') return 'video/ogg';
  return 'application/octet-stream';
}

// fallback to index.html for SPA paths
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT} — DB: ${dbPath}`));
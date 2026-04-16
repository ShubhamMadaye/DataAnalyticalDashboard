// server.js — DataLens Production Server
'use strict';
require('dotenv').config();

const express     = require('express');
const helmet      = require('helmet');
const cors        = require('cors');
const morgan      = require('morgan');
const rateLimit   = require('express-rate-limit');
const path        = require('path');
const http        = require('http');
const { WebSocketServer } = require('ws');
const { initDB, pool }    = require('./db/init');

const app    = express();
const server = http.createServer(app);

// ── WebSocket server ──────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server });
const clients = new Map(); // userId → Set<ws>

wss.on('connection', (ws, req) => {
  ws.on('message', raw => {
    try {
      const { type, token } = JSON.parse(raw);
      if (type === 'auth' && token) {
        const jwt  = require('jsonwebtoken');
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        ws.userId = payload.userId;
        if (!clients.has(ws.userId)) clients.set(ws.userId, new Set());
        clients.get(ws.userId).add(ws);
        ws.send(JSON.stringify({ type: 'auth_ok' }));
      }
    } catch { /* ignore bad messages */ }
  });
  ws.on('close', () => {
    if (ws.userId && clients.has(ws.userId)) {
      clients.get(ws.userId).delete(ws);
    }
  });
});

// Broadcast to a specific user's sockets
function pushToUser(userId, payload) {
  const sockets = clients.get(userId);
  if (!sockets) return;
  const msg = JSON.stringify(payload);
  sockets.forEach(ws => {
    if (ws.readyState === ws.OPEN) ws.send(msg);
  });
}
app.locals.pushToUser = pushToUser;

// ── Security middleware ────────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:     ["'self'", "'unsafe-inline'", 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'cdn.sheetjs.com'],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc:      ["'self'", "'unsafe-inline'", 'fonts.googleapis.com'],
      fontSrc:       ["'self'", 'fonts.gstatic.com'],
      imgSrc:        ["'self'", 'data:', 'blob:'],
      connectSrc:    ["'self'", 'ws:', 'wss:'],
    }
  }
}));

app.use(cors({
  origin: process.env.NODE_ENV === 'production' ? false : '*',
  credentials: true
}));

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Rate limiting ─────────────────────────────────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20,
  message: { error: 'Too many requests from this IP, please try again in 15 minutes' }
});
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 200,
  message: { error: 'Rate limit exceeded' }
});

// ── Static files ──────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth',     authLimiter, require('./routes/auth'));
app.use('/api/datasets', apiLimiter,  require('./routes/datasets'));
app.use('/api/admin',    apiLimiter,  require('./routes/admin'));

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/api/health', async (_req, res) => {
  try {
    const [uRows] = await pool.query('SELECT COUNT(*) as c FROM users');
    const [dRows] = await pool.query('SELECT COUNT(*) as c FROM datasets');
    res.json({ status: 'ok', version: '2.0.0', users: uRows[0].c, datasets: dRows[0].c });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// ── SPA catch-all (send login page for unknown routes) ────────────────────────
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// ── Error handler ─────────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (err.code === 'LIMIT_FILE_SIZE')
    return res.status(413).json({ error: 'File too large (max 50 MB)' });
  console.error(err);
  res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

initDB().then(() => {
  server.listen(PORT, () => {
    console.log(`\n🚀  DataLens Server running → http://localhost:${PORT}`);
    console.log(`🔑  Admin credentials    → ${process.env.ADMIN_EMAIL} / ${process.env.ADMIN_PASSWORD}`);
    console.log(`📊  Environment         → ${process.env.NODE_ENV}\n`);
  });
}).catch(err => {
  console.error('Failed to initialize database, shutting down.', err);
  process.exit(1);
});

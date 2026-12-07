'use strict';
const express = require('express');
const helmet = require('helmet');
const { Pool, Client } = require('pg');
const { timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');

function log(event, fields = {}) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), event, ...fields }));
}
function createPool() {
  const secret = process.env.DB_SECRET_JSON ? JSON.parse(process.env.DB_SECRET_JSON) : {};
  if (process.env.NODE_ENV === 'production' && process.env.DB_SSL !== 'true') throw new Error('Production requires verified database TLS');
  return new Pool({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 5432),
    user: secret.username || process.env.DB_USER,
    password: secret.password || process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'tasksdb',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true, ca: readFileSync(process.env.DB_CA_PATH || './certs/global-bundle.pem', 'utf8') } : false,
    max: 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
    statement_timeout: 5000, query_timeout: 6000,
  });
}
async function initializeDatabase(pool) {
  // Idempotent for this small assignment. Use versioned migrations for a larger application.
  await pool.query('CREATE TABLE IF NOT EXISTS tasks (id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title VARCHAR(200) NOT NULL, description TEXT NOT NULL DEFAULT \'\', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
}
function createApp(pool, options = {}) {
  const apiKey = options.apiKey || process.env.API_KEY;
  if (!apiKey || Buffer.byteLength(apiKey) < 24) throw new Error('API_KEY must contain at least 24 bytes');
  const expectedKey = Buffer.from(apiKey);
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((req, res, next) => {
    const start = performance.now();
    res.on('finish', () => log('http_request', { method: req.method, path: req.path, status: res.statusCode, durationMs: Number((performance.now() - start).toFixed(2)) }));
    next();
  });
  app.get('/', (req, res) => res.json({ message: 'API is running!' }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.use((req, res, next) => {
    const received = Buffer.from(req.get('x-api-key') || '');
    if (received.length !== expectedKey.length || !timingSafeEqual(received, expectedKey)) return res.status(401).json({ error: 'Unauthorized' });
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  const route = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
  app.get('/db-check', route(async (req, res) => {
    const result = await pool.query('SELECT current_database() AS database, NOW() AS server_time, (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls');
    res.json({ connected: true, ...result.rows[0] });
  }));
  function validateTask(req, res, next) {
    const { title, description = '' } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 200 || typeof description !== 'string' || description.length > 5000) return res.status(400).json({ error: 'title must be 1–200 characters; description must be at most 5000 characters' });
    req.task = { title: title.trim(), description };
    next();
  }
  app.param('id', (req, res, next, id) => {
    if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) return res.status(400).json({ error: 'Invalid task ID' });
    next();
  });
  app.post('/tasks', validateTask, route(async (req, res) => {
    const { rows } = await pool.query('INSERT INTO tasks (title, description) VALUES ($1, $2) RETURNING *', [req.task.title, req.task.description]);
    res.status(201).json(rows[0]);
  }));
  app.get('/tasks', route(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM tasks ORDER BY id ASC LIMIT 100');
    res.json(rows);
  }));
  app.get('/tasks/:id', route(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM tasks WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Task not found' });
    res.json(rows[0]);
  }));
  app.put('/tasks/:id', validateTask, route(async (req, res) => {
    const { rows } = await pool.query('UPDATE tasks SET title = $1, description = $2 WHERE id = $3 RETURNING *', [req.task.title, req.task.description, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Task not found' });
    res.json(rows[0]);
  }));
  app.delete('/tasks/:id', route(async (req, res) => {
    const { rows } = await pool.query('DELETE FROM tasks WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Task not found' });
    res.json({ message: 'Task deleted', id: rows[0].id });
  }));
  if (process.env.DEMO_MODE === 'true') {
    app.post('/demo/error', (req, res) => res.status(500).json({ error: 'Intentional demonstration error' }));
    app.post('/demo/db-failure', route(async (req, res) => {
      // A separate connection to a closed local port exercises the real connection-failure logger.
      // It never changes RDS networking or interrupts the live database pool.
      const client = new Client({ host: '127.0.0.1', port: 1, connectionTimeoutMillis: 1000 });
      try { await client.connect(); } catch (error) {
        log('db_connection_failure', { code: error.code || 'UNKNOWN', demonstration: true });
        return res.status(503).json({ error: 'Intentional database connection failure demonstration' });
      } finally { await client.end().catch(() => {}); }
      res.status(500).json({ error: 'Unexpected demonstration connection success' });
    }));
  }
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    // PG connection errors have SQLSTATE class 08 or standard socket error codes.
    const code = String(error.code || 'UNKNOWN');
    log(/^(08|ECONN|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|57P0|28P01)/.test(code) ? 'db_connection_failure' : 'request_failure', { code });
    res.status(500).json({ error: 'Server error' });
  });
  return app;
}
module.exports = { createApp, createPool, initializeDatabase, log };

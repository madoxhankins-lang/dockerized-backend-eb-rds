'use strict';
const { createApp, createPool, initializeDatabase, log } = require('./src/app');

async function start() {
  const pool = createPool();
  pool.on('error', (error) => log('db_connection_failure', { code: error.code || 'UNKNOWN' }));
  await initializeDatabase(pool);
  const server = createApp(pool).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => log('started', { port: Number(process.env.PORT || 3000) }));
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => process.exit(1), 10000).unref();
    server.close(async () => { await pool.end(); clearTimeout(timer); process.exit(0); });
  }
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
start().catch(error => {
  log('startup_failure', { code: error.code || 'UNKNOWN' });
  if (error.code) log('db_connection_failure', { code: error.code });
  process.exit(1);
});

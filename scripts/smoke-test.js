'use strict';
const assert = require('node:assert/strict');
const base = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const key = process.env.API_KEY;
if (!key) throw new Error('Set API_KEY in the current shell');
let passed = 0;
async function check(path, status, { method = 'GET', body, auth = true, overrideKey } = {}) {
  const response = await fetch(base + path, { method, headers: { ...(auth ? { 'x-api-key': overrideKey || key } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const data = await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
  console.log(`PASS ${method} ${path}: ${status}`); passed++;
  return data;
}
(async () => {
  await check('/health', 200, { auth: false });
  await check('/tasks', 401, { auth: false });
  await check('/tasks', 401, { overrideKey: 'wrong-key' });
  const db = await check('/db-check', 200);
  assert.equal(db.connected, true);
  if (process.env.EXPECT_DB_TLS === 'true') assert.equal(db.tls, true, 'RDS TLS must be enabled');
  await check('/tasks', 400, { method: 'POST', body: { title: '' } });
  await check('/tasks/nope', 400);
  await check('/tasks/2147483648', 400);
  const created = await check('/tasks', 201, { method: 'POST', body: { title: 'Deployment proof', description: 'Live PostgreSQL CRUD verification' } });
  try {
    const fetched = await check(`/tasks/${created.id}`, 200);
    assert.equal(fetched.title, 'Deployment proof');
    const list = await check('/tasks', 200);
    assert.ok(list.some(task => task.id === created.id));
    const updated = await check(`/tasks/${created.id}`, 200, { method: 'PUT', body: { title: "Parameterized SQL: ' OR 1=1 --", description: 'Updated safely' } });
    assert.equal(updated.description, 'Updated safely');
  } finally { await check(`/tasks/${created.id}`, 200, { method: 'DELETE' }); }
  await check(`/tasks/${created.id}`, 404);
  console.log(`All ${passed} HTTP checks passed. Database: ${db.database}; TLS: ${db.tls}`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });

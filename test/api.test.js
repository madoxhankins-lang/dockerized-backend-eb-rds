'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
test('authentication and validation reject requests before database queries', async () => {
  let queries = 0;
  const pool = { query: async () => { queries++; throw new Error('Unexpected database query'); } };
  const server = createApp(pool, { apiKey: 'test-key-with-at-least-24-characters' }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'x-api-key': 'test-key-with-at-least-24-characters', 'content-type': 'application/json' };
  try {
    assert.equal((await fetch(base + '/health')).status, 200);
    assert.equal((await fetch(base + '/tasks')).status, 401);
    assert.equal((await fetch(base + '/tasks', { headers: { 'x-api-key': 'wrong' } })).status, 401);
    assert.equal((await fetch(base + '/tasks', { method: 'POST', headers, body: JSON.stringify({ title: ' ' }) })).status, 400);
    assert.equal((await fetch(base + '/tasks/nope', { headers })).status, 400);
    assert.equal((await fetch(base + '/tasks', { method: 'POST', headers, body: '{broken' })).status, 400);
    assert.equal(queries, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('database connection errors return generic errors without leaking secrets', async () => {
  const server = createApp({ query: async () => { throw Object.assign(new Error('secret-password'), { code: 'ECONNREFUSED' }); } }, { apiKey: 'test-key-with-at-least-24-characters' }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/tasks`, { headers: { 'x-api-key': 'test-key-with-at-least-24-characters' } });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Server error' });
  } finally { await new Promise(resolve => server.close(resolve)); }
});

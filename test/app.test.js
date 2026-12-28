import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createQuota } from '../src/quota.js';
import { createMockBackend } from '../src/mock.js';
import { loadConfig } from '../src/config.js';

const tmpFile = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'q-')), 'q.json');

async function start(t, env = {}) {
  const config = loadConfig(env);
  const server = createApp({
    config, backend: createMockBackend(), quota: createQuota(tmpFile(), config.maxRequestsPerDay),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const ask = async (body, headers = {}) => {
    const res = await fetch(`${url}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
  };
  return { url, port: server.address().port, ask };
}
const idOf = (r) => JSON.parse(r.text.split('\n\n')[0].slice(6)).conversationId;

test('responde em streaming', async (t) => {
  const { ask } = await start(t);
  const r = await ask({ prompt: 'oi' });
  assert.equal(r.status, 200);
  assert.match(r.text, /"type":"done"/);
});

test('limites de tamanho, turnos e dia', async (t) => {
  const { ask } = await start(t, { MAX_INPUT_CHARS: '5', MAX_TURNS_PER_CONVERSATION: '1', MAX_REQUESTS_PER_DAY: '2' });
  assert.equal((await ask({ prompt: 'longa demais' })).status, 413);
  const first = await ask({ prompt: 'oi' });
  assert.equal((await ask({ prompt: 'oi', conversationId: idOf(first) })).status, 409);
  assert.equal((await ask({ prompt: 'oi' })).status, 200);
  assert.equal((await ask({ prompt: 'oi' })).status, 429);
});

test('corta resposta grande e respeita o tempo máximo', async (t) => {
  const cut = await start(t, { MAX_OUTPUT_CHARS: '20' });
  assert.match((await cut.ask({ prompt: 'oi' })).text, /cortada/);
  const slow = await start(t, { TIMEOUT_MS: '30' });
  assert.match((await slow.ask({ prompt: 'oi' })).text, /Tempo esgotado/);
});

test('uma geração por vez', async (t) => {
  const { ask } = await start(t);
  const results = await Promise.all([ask({ prompt: 'a' }), ask({ prompt: 'b' })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 429]);
});

test('recusa outras origens, outro Host e formulários simples', async (t) => {
  const { ask, port } = await start(t);
  assert.equal((await ask({ prompt: 'oi' }, { Origin: 'http://malicioso.example' })).status, 403);
  assert.equal((await ask({ prompt: 'oi' }, { 'Content-Type': 'text/plain' })).status, 404);
  const status = await new Promise((resolve) => {
    request({ port, host: '127.0.0.1', path: '/api/status', headers: { Host: 'evil.example' } },
      (res) => { res.resume(); resolve(res.statusCode); }).end();
  });
  assert.equal(status, 403);
});

test('cota persiste e arquivo corrompido bloqueia', () => {
  const file = tmpFile();
  assert.ok(createQuota(file, 1).take());
  assert.equal(createQuota(file, 1).take(), false);
  writeFileSync(file, 'lixo');
  assert.equal(createQuota(file, 1).take(), false);
});

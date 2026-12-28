import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createOpenAIBackend } from '../src/openai.js';
import { loadConfig } from '../src/config.js';

test('API compatível: streaming, histórico, limite de tokens e erros', async (t) => {
  const calls = [];
  let status = 200;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    res.writeHead(status, { 'Content-Type': 'text/event-stream' });
    if (status !== 200) return res.end('falhou');
    const line = `data: ${JSON.stringify({ choices: [{ delta: { content: 'olá' } }] })}\r\n\r\n`;
    res.write(line.slice(0, 10)); // evento partido em dois pacotes
    res.write(line.slice(10));
    res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());

  const backend = createOpenAIBackend(loadConfig({
    API_BASE_URL: `http://127.0.0.1:${server.address().port}/v1/`, API_MODEL: 'fake',
  }));
  const chat = await backend.createConversation();
  const run = async (prompt) => {
    let text = '';
    const usage = await chat.ask(prompt, { signal: AbortSignal.timeout(5000), onDelta: (d) => { text += d; } });
    return { text, usage };
  };
  const first = await run('um');
  assert.equal(first.text, 'olá');
  assert.deepEqual(first.usage, { inputTokens: 7, outputTokens: 2, credits: null });
  await run('dois');
  assert.equal(calls[1].messages.length, 4);
  assert.equal(calls[1].max_tokens, 800);
  status = 500;
  await assert.rejects(run('três'), /500: falhou/);
});

test('não envia chave por http para fora da máquina', () => {
  assert.throws(() => createOpenAIBackend(loadConfig({
    API_BASE_URL: 'http://exemplo.test/v1', API_KEY: 'x', API_MODEL: 'm',
  })), /https/);
});

test('servidor desligado gera mensagem compreensível', async () => {
  const backend = createOpenAIBackend(loadConfig({ API_BASE_URL: 'http://127.0.0.1:1/v1', API_MODEL: 'm' }));
  const chat = await backend.createConversation();
  await assert.rejects(
    chat.ask('oi', { signal: AbortSignal.timeout(5000), onDelta() {} }),
    /Ollama está aberto/,
  );
});

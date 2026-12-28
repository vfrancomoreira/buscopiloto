// Exercita o SDK de verdade contra um "modelo" falso local: nenhum token do Copilot é gasto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createCopilotBackend, cheapestModel } from '../src/copilot.js';
import { loadConfig } from '../src/config.js';

const calls = [];
function fakeProvider() {
  return createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw || '{}'));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (delta, extra = {}) => `data: ${JSON.stringify({
      id: 'x', object: 'chat.completion.chunk', created: 0, model: 'fake',
      choices: [{ index: 0, delta, finish_reason: null }], ...extra,
    })}\n\n`;
    res.write(chunk({ role: 'assistant', content: 'resposta ' }));
    res.write(chunk({ content: 'falsa' }));
    res.write(`data: ${JSON.stringify({
      id: 'x', object: 'chat.completion.chunk', created: 0, model: 'fake',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
    })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
}

test('SDK: streaming, uma chamada por pergunta, sem ferramentas e prompt curto', async (t) => {
  const provider = fakeProvider();
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  const backend = await createCopilotBackend(loadConfig({}), {
    model: 'fake',
    provider: { type: 'openai', baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, apiKey: 'fake' },
  });
  t.after(async () => { await backend.stop(); provider.close(); });

  const conversation = await backend.createConversation();
  for (const prompt of ['primeira', 'segunda']) {
    let text = '';
    const usage = await conversation.ask(prompt, {
      signal: AbortSignal.timeout(30_000), onDelta: (d) => { text += d; },
    });
    assert.equal(text, 'resposta falsa');
    assert.equal(usage.inputTokens, 11);
    assert.equal(usage.outputTokens, 3);
  }
  await conversation.close();

  assert.equal(calls.length, 2, 'não pode haver chamadas extras ao modelo');
  for (const call of calls) assert.ok(!call.tools?.length, 'nenhuma ferramenta deve ser enviada');
  const size = JSON.stringify(calls[0].messages).length;
  console.log(`# 1ª chamada: ${size} caracteres de mensagens`);
  assert.ok(size < 3000, `contexto grande demais: ${size}`);
});

test('escolhe o modelo mais barato e ignora os sem preço ou desativados', () => {
  const model = (id, inputPrice, outputPrice, state) => ({
    id, policy: state && { state }, billing: { tokenPrices: { inputPrice, outputPrice } },
  });
  assert.equal(cheapestModel([model('caro', 5, 25), model('off', 0.1, 0.1, 'disabled'), model('barato', 1, 6), { id: 'sem' }]), 'barato');
  assert.equal(cheapestModel([{ id: 'sem' }]), null);
});

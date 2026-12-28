import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
const MAX_CONVERSATIONS = 5;

export function createApp({ config, backend, quota }) {
  const conversations = new Map(); // id → { chat, turns }
  let busy = false;

  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };

  async function drop(id) {
    const conversation = conversations.get(id);
    conversations.delete(id);
    await conversation?.chat.close();
  }

  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 64_000) throw new Error('corpo grande demais');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  async function chat(req, res) {
    let body;
    try { body = await readJson(req); } catch { return json(res, 400, { error: 'JSON inválido.' }); }
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) return json(res, 400, { error: 'Digite uma pergunta.' });
    if (prompt.length > config.maxInputChars) {
      return json(res, 413, { error: `Pergunta acima de ${config.maxInputChars} caracteres.` });
    }
    let id = body.conversationId;
    let conversation = conversations.get(id);
    if (conversation && conversation.turns >= config.maxTurns) {
      return json(res, 409, { error: `Limite de ${config.maxTurns} perguntas nesta conversa. Comece uma nova.` });
    }
    // Uma geração por vez. Marcado antes de qualquer await para não haver corrida.
    if (busy) return json(res, 429, { error: 'Aguarde a resposta atual terminar.' });
    busy = true;

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new Error('Tempo esgotado.')), config.timeoutMs);
    res.on('close', () => abort.abort(new Error('Cancelado.')));
    const send = (event) => res.writableEnded || res.destroyed || res.write(`data: ${JSON.stringify(event)}\n\n`);
    try {
      if (!quota.take()) return json(res, 429, { error: 'Limite diário de perguntas atingido.' });
      if (!conversation) {
        if (conversations.size >= MAX_CONVERSATIONS) await drop(conversations.keys().next().value);
        id = randomUUID();
        conversation = { chat: await backend.createConversation(), turns: 0 };
        conversations.set(id, conversation);
      }
      conversation.turns += 1;

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      send({ type: 'start', conversationId: id });
      let length = 0;
      const usage = await conversation.chat.ask(prompt, {
        signal: abort.signal,
        onDelta(text) {
          if (abort.signal.aborted) return;
          send({ type: 'delta', text });
          length += text.length;
          if (length > config.maxOutputChars) abort.abort(new Error('Resposta cortada no limite de tamanho.'));
        },
      });
      send({ type: 'done', usage, remaining: quota.remaining() });
    } catch (err) {
      const message = abort.signal.aborted ? abort.signal.reason.message : err.message;
      console.error('[chat]', message);
      await drop(id); // sessão em estado incerto não é reaproveitada
      if (!res.headersSent) return json(res, 502, { error: message });
      send({ type: 'error', error: message });
    } finally {
      clearTimeout(timer);
      busy = false;
    }
    res.end();
  }

  return createServer(async (req, res) => {
    // Só aceita o próprio localhost: bloqueia outros sites (e DNS rebinding) de gastarem seus créditos.
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || (origin && origin !== `http://${host}`)) {
      return json(res, 403, { error: 'Origem não permitida.' });
    }
    res.setHeader('Content-Security-Policy', "default-src 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) {
        const [file, type] = FILES[pathname];
        const content = await readFile(new URL(`../public/${file}`, import.meta.url));
        res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
        return res.end(content);
      }
      if (req.method === 'GET' && pathname === '/api/status') {
        return json(res, 200, {
          mode: config.mode, model: backend.model, remaining: quota.remaining(),
          maxInputChars: config.maxInputChars,
        });
      }
      if (req.method === 'POST' && req.headers['content-type']?.startsWith('application/json')) {
        if (pathname === '/api/chat') return await chat(req, res);
        if (pathname === '/api/reset') {
          const body = await readJson(req);
          if (!busy) await drop(body?.conversationId);
          return json(res, 200, { ok: true });
        }
      }
      json(res, 404, { error: 'Não encontrado.' });
    } catch (err) {
      console.error(err);
      if (!res.headersSent) json(res, 500, { error: 'Erro interno.' });
      else res.end();
    }
  });
}

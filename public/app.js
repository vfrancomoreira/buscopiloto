const $ = (id) => document.getElementById(id);
let conversationId = null;
let controller = null;

// Monta o DOM só com textContent: a resposta do modelo nunca é interpretada como HTML.
function render(element, markdown) {
  element.replaceChildren(...markdown.split('```').map((part, i) => {
    if (i % 2) {
      const pre = document.createElement('pre');
      pre.textContent = part.replace(/^[\w+-]*\n/, '');
      return pre;
    }
    const span = document.createElement('span');
    part.split('**').forEach((text, j) => {
      const node = document.createElement(j % 2 ? 'strong' : 'span');
      node.textContent = text;
      span.append(node);
    });
    return span;
  }));
}

function add(className, text = '') {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  $('thread').append(element);
  return element;
}

async function status() {
  const s = await (await fetch('/api/status')).json();
  $('badge').textContent = s.mode === 'mock' ? 'Modo simulado (zero tokens)' : `${s.mode === 'copilot' ? 'Copilot' : 'API'} · ${s.model}`;
  $('info').textContent = `${s.remaining} perguntas restantes hoje`;
  $('q').maxLength = s.maxInputChars;
}

async function ask(prompt) {
  document.body.classList.remove('home');
  add('question', prompt);
  const answer = add('answer', '…');
  controller = new AbortController();
  $('send').disabled = $('new').disabled = true;
  $('stop').hidden = false;
  let text = '';
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, conversationId }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error((await res.json()).error);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let finished = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const events = (buffer + value).split('\n\n');
      buffer = events.pop();
      for (const raw of events) {
        const event = JSON.parse(raw.slice('data: '.length));
        if (event.type === 'start') conversationId = event.conversationId;
        if (event.type === 'delta') render(answer, text += event.text);
        if (event.type === 'error') throw new Error(event.error);
        if (event.type === 'done') {
          finished = true;
          const { inputTokens, outputTokens, credits } = event.usage;
          $('info').textContent = `Tokens: ${inputTokens} entrada, ${outputTokens} saída · `
            + (credits === null ? '' : `${credits.toFixed(3)} créditos · `)
            + `${event.remaining} perguntas restantes hoje`;
        }
      }
    }
    if (!finished) throw new Error('Conexão encerrada antes do fim.');
  } catch (err) {
    conversationId = null;
    if (!text) answer.textContent = '';
    add('error', err.name === 'AbortError' ? 'Interrompido.' : `${err.message} (o contexto da conversa foi reiniciado)`);
  } finally {
    controller = null;
    $('send').disabled = $('new').disabled = false;
    $('stop').hidden = true;
    $('q').focus();
  }
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const prompt = $('q').value.trim();
  if (!prompt || controller) return;
  $('q').value = '';
  ask(prompt);
});
$('stop').addEventListener('click', () => controller?.abort());
$('new').addEventListener('click', async () => {
  await fetch('/api/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId }),
  });
  conversationId = null;
  $('thread').replaceChildren();
  document.body.classList.add('home');
  status();
});

status();

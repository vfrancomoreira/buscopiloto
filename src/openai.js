// Integração com qualquer API no formato /chat/completions (Ollama, OpenAI, Groq, OpenRouter...).
const SYSTEM_PROMPT = 'Você é um assistente de busca. Responda em português do Brasil, '
  + 'de forma direta, em no máximo 200 palavras, salvo pedido explícito de detalhes. '
  + 'Você não acessa a internet nem arquivos; se não souber, diga que não sabe.';

export function createOpenAIBackend({ apiBaseUrl, apiKey, apiModel, maxOutputTokens }) {
  if (!apiModel) throw new Error('PROVIDER=api exige API_MODEL no .env');
  const url = new URL(`${apiBaseUrl.replace(/\/+$/, '')}/chat/completions`);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (apiKey && url.protocol !== 'https:' && !local) {
    throw new Error('Com API_KEY, API_BASE_URL precisa ser https');
  }
  const limitField = url.hostname === 'api.openai.com' ? 'max_completion_tokens' : 'max_tokens';

  return {
    model: apiModel,
    async createConversation() {
      const history = [{ role: 'system', content: SYSTEM_PROMPT }];
      return {
        async ask(prompt, { onDelta, signal }) {
          const messages = [...history, { role: 'user', content: prompt }];
          const res = await fetch(url, {
            method: 'POST',
            signal,
            redirect: 'error', // a chave não pode seguir para outro endereço
            headers: {
              'Content-Type': 'application/json',
              ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            },
            body: JSON.stringify({
              model: apiModel,
              messages,
              stream: true,
              stream_options: { include_usage: true },
              [limitField]: maxOutputTokens,
            }),
          }).catch((err) => {
            if (signal.aborted) throw err;
            throw new Error(`Não foi possível conectar a ${url.origin}. `
              + (local ? 'O Ollama está aberto?' : 'Confira API_BASE_URL e a internet.'));
          });
          if (!res.ok) {
            const detail = (await res.text()).slice(0, 300);
            throw new Error(`A API respondeu ${res.status}: ${detail}`);
          }

          const usage = { inputTokens: 0, outputTokens: 0, credits: null };
          let answer = '';
          let buffer = '';
          let finished = false;
          for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
            const lines = (buffer + chunk).split('\n');
            buffer = lines.pop();
            for (const line of lines) {
              if (!line.startsWith('data:')) continue;
              const data = line.slice(5).trim();
              if (data === '[DONE]') { finished = true; continue; }
              const event = JSON.parse(data);
              if (event.error) throw new Error(event.error.message ?? String(event.error));
              const choice = event.choices?.[0];
              const text = choice?.delta?.content;
              if (text) { answer += text; onDelta(text); }
              if (choice?.finish_reason) finished = true;
              if (choice?.finish_reason === 'length') onDelta('\n\n[resposta cortada no limite de tokens]');
              if (event.usage) {
                usage.inputTokens = event.usage.prompt_tokens ?? 0;
                usage.outputTokens = event.usage.completion_tokens ?? 0;
              }
            }
          }
          if (!finished) throw new Error('A API encerrou a resposta antes do fim.');
          // Só entra no histórico o que terminou bem.
          history.push({ role: 'user', content: prompt }, { role: 'assistant', content: answer });
          return usage;
        },
        async close() {},
      };
    },
    async stop() {},
  };
}

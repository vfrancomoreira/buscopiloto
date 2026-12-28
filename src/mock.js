import { setTimeout as sleep } from 'node:timers/promises';

export function createMockBackend() {
  return {
    model: 'simulado',
    async createConversation() {
      return {
        async ask(prompt, { onDelta, signal }) {
          const text = `**Modo simulado** (nenhum token gasto).\n\nVocê perguntou: ${prompt}\n\n`
            + '```js\nconsole.log("resposta de exemplo");\n```';
          for (const piece of text.match(/[\s\S]{1,12}/g)) {
            await sleep(15, undefined, { signal });
            onDelta(piece);
          }
          return { inputTokens: 0, outputTokens: 0, credits: 0 };
        },
        async close() {},
      };
    },
    async stop() {},
  };
}

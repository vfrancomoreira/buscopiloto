import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { CopilotClient } from '@github/copilot-sdk';

// Substitui o prompt de agente do Copilot CLI por um curto: menos tokens em TODA chamada.
const SYSTEM_PROMPT = 'Você é um assistente de busca. Responda em português do Brasil, '
  + 'de forma direta, em no máximo 200 palavras, salvo pedido explícito de detalhes. '
  + 'Você não acessa a internet nem arquivos; se não souber, diga que não sabe.';

export function cheapestModel(models) {
  const price = (m) => {
    const p = m.billing?.tokenPrices;
    return p?.inputPrice != null && p?.outputPrice != null ? p.inputPrice + p.outputPrice : null;
  };
  const priced = models
    .filter((m) => m.id !== 'auto' && m.policy?.state !== 'disabled' && price(m) !== null)
    .sort((a, b) => price(a) - price(b));
  return priced[0]?.id ?? null;
}

// sessionOverrides existe para os testes apontarem o SDK a um provedor falso local.
export async function createCopilotBackend(config, sessionOverrides = {}) {
  const usingFakeProvider = Boolean(sessionOverrides.provider);
  if (!config.token && !usingFakeProvider) {
    throw new Error('PROVIDER=copilot exige COPILOT_GITHUB_TOKEN no .env');
  }

  const baseDirectory = await mkdtemp(path.join(os.tmpdir(), 'buscopiloto-'));
  const client = new CopilotClient({
    mode: 'empty',
    baseDirectory,
    useLoggedInUser: false,
    ...(config.token ? { gitHubToken: config.token } : {}),
    logLevel: 'error',
  });
  const stop = async () => {
    await client.stop();
    await rm(baseDirectory, { recursive: true, force: true });
  };

  let model = sessionOverrides.model || config.model;
  try {
    await client.start();
    if (!model) model = cheapestModel(await client.listModels()); // listar modelos não gera tokens
    if (!model) throw new Error('Sem preço dos modelos: defina COPILOT_MODEL no .env');
  } catch (err) {
    await stop();
    throw err;
  }

  return {
    model,
    async createConversation() {
      const session = await client.createSession({
        model,
        streaming: true,
        availableTools: [], // chatbot puro: sem shell, sem arquivos, sem web
        systemMessage: { mode: 'replace', content: SYSTEM_PROMPT },
        infiniteSessions: { enabled: false },
        skipCustomInstructions: true,
        enableConfigDiscovery: false,
        ...(config.maxAiCredits ? { sessionLimits: { maxAiCredits: config.maxAiCredits } } : {}),
        onPermissionRequest: () => ({ kind: 'reject' }),
        ...sessionOverrides,
      });

      return {
        async ask(prompt, { onDelta, signal }) {
          const usage = { inputTokens: 0, outputTokens: 0, credits: 0 };
          let failure;
          let done;
          const idle = new Promise((resolve) => { done = resolve; });
          const off = [
            session.on('assistant.message_delta', (e) => onDelta(e.data.deltaContent)),
            session.on('assistant.usage', (e) => {
              usage.inputTokens += e.data.inputTokens ?? 0;
              usage.outputTokens += e.data.outputTokens ?? 0;
              usage.credits += (e.data.copilotUsage?.totalNanoAiu ?? 0) / 1e9;
            }),
            session.on('session.error', (e) => { failure = new Error(e.data.message); done(); }),
            session.on('session.limits_exhausted.requested', () => {
              failure = new Error('Limite de créditos da conversa atingido. Comece uma nova.');
              done();
            }),
            session.on('session.idle', () => done()),
          ];
          const onAbort = () => { failure = signal.reason; done(); };
          signal.addEventListener('abort', onAbort, { once: true });
          try {
            signal.throwIfAborted();
            await session.send({ prompt });
            await idle;
            if (failure) throw failure;
            return usage;
          } finally {
            signal.removeEventListener('abort', onAbort);
            off.forEach((unsubscribe) => unsubscribe());
            // abort() interrompe a geração no runtime, para não continuar cobrando.
            if (failure) await session.abort().catch(() => {});
          }
        },
        async close() {
          await session.disconnect().catch(() => {});
          await client.deleteSession(session.sessionId).catch(() => {});
        },
      };
    },
    stop,
  };
}

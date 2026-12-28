import { fileURLToPath } from 'node:url';
import { loadConfig } from './src/config.js';
import { createQuota } from './src/quota.js';
import { createApp } from './src/app.js';

const config = loadConfig();
const backends = {
  mock: async () => (await import('./src/mock.js')).createMockBackend(),
  api: async () => (await import('./src/openai.js')).createOpenAIBackend(config),
  copilot: async () => (await import('./src/copilot.js')).createCopilotBackend(config),
};
const backend = await backends[config.mode]();
const quota = createQuota(
  fileURLToPath(new URL(`./.data/quota-${config.mode}.json`, import.meta.url)),
  config.maxRequestsPerDay,
);

const server = createApp({ config, backend, quota });
// 127.0.0.1 de propósito: quem acessar este servidor gasta os SEUS créditos.
server.listen(config.port, '127.0.0.1', () => {
  console.log(`Buscopiloto em http://localhost:${config.port}  [modo ${config.mode}, modelo ${backend.model}]`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    server.close();
    server.closeAllConnections();
    await backend.stop();
    process.exit(0);
  });
}

const int = (env, name, fallback) => {
  const value = Number(env[name] || fallback);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} precisa ser um inteiro >= 0`);
  return value;
};

export function loadConfig(env = process.env) {
  const mode = env.PROVIDER || 'mock';
  if (!['mock', 'api', 'copilot'].includes(mode)) throw new Error('PROVIDER deve ser "mock", "api" ou "copilot"');
  return {
    mode,
    // De propósito não usamos GH_TOKEN/GITHUB_TOKEN: gastar créditos tem que ser uma escolha explícita.
    token: env.COPILOT_GITHUB_TOKEN || '',
    model: env.COPILOT_MODEL || '',
    apiBaseUrl: env.API_BASE_URL || 'http://127.0.0.1:11434/v1', // Ollama local
    apiKey: env.API_KEY || '',
    apiModel: env.API_MODEL || '',
    maxOutputTokens: int(env, 'MAX_OUTPUT_TOKENS', 800),
    port: int(env, 'PORT', 3000),
    maxRequestsPerDay: int(env, 'MAX_REQUESTS_PER_DAY', 30),
    maxTurns: int(env, 'MAX_TURNS_PER_CONVERSATION', 6),
    maxInputChars: int(env, 'MAX_INPUT_CHARS', 2000),
    maxOutputChars: int(env, 'MAX_OUTPUT_CHARS', 4000),
    maxAiCredits: int(env, 'MAX_AI_CREDITS_PER_CONVERSATION', 30),
    timeoutMs: int(env, 'TIMEOUT_MS', 180000),
  };
}

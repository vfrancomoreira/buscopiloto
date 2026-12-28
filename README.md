# Buscopiloto

Uma página com cara de buscador que é só um chat sobre um modelo de linguagem: Ollama, qualquer API compatível com OpenAI ou GitHub Copilot.

## Rodar (sem gastar nada)

Requer Node 22.12 ou mais novo.

```bash
npm ci
npm start        # http://localhost:3000, em modo simulado
npm test         # não usa sua conta nem tokens do Copilot
```

No Windows, com Node e Ollama instalados, um duplo clique em `testar-windows.bat` instala, testa, baixa o modelo e inicia o app.

## Usar um modelo de verdade

Copie `.env.example` para `.env` (`cp` no Linux/macOS, `copy` no Windows), escolha **uma** opção e rode `npm start`.

### Ollama (local, sem chave e sem custo por token)

Instale o [Ollama](https://ollama.com), rode `ollama pull llama3.2` e use:

```
PROVIDER=api
API_MODEL=llama3.2
```

### Outra API compatível com OpenAI

```
PROVIDER=api
API_BASE_URL=https://.../v1
API_MODEL=nome-do-modelo
API_KEY=sua-chave
```

Pode ser cobrada: confira o preço do provedor e defina um limite de gasto na conta.

### GitHub Copilot

`PROVIDER=copilot` e `COPILOT_GITHUB_TOKEN` (fine-grained PAT com a permissão **Copilot Requests**).
Consome créditos de IA.

## Travas de consumo (ajustáveis no `.env`)

| Trava | Padrão |
| --- | --- |
| Perguntas por dia (contador em `.data/`) | 30 |
| Perguntas por conversa (o histórico é reenviado, então cada uma custa mais) | 6 |
| Tamanho da pergunta | 2000 caracteres |
| Corte da resposta | 4000 caracteres |
| Créditos por conversa (só Copilot, limite "suave") | 30 |
| Tokens de saída (só `api`) | 800 |
| Tempo máximo por resposta | 180 s |
| Gerações simultâneas | 1 |

Além disso: prompt de sistema curto no lugar do prompt de agente, nenhuma ferramenta (sem shell, arquivos ou web),
no Copilot, modelo mais barato por padrão e nenhuma chamada automática.

## Não publique este servidor

Quem acessa a página gasta os créditos do dono do token. Por isso o servidor escuta só em `127.0.0.1`,
recusa outras origens e não tem login. **Nunca faça commit do `.env`.** Para hospedar, seria preciso
autenticar cada usuário com a própria conta do GitHub (OAuth).

## Como funciona

```
navegador ──POST /api/chat──▶ Node (src/app.js) ──▶ src/openai.js ou src/copilot.js ──▶ modelo
          ◀──── streaming ────
```

## Limitações

- Testado no Windows com Ollama e `llama3.2`. O Copilot e os provedores pagos não foram testados com contas reais.
- O `llama3.2` é um modelo pequeno: pode errar fatos e ser lento sem placa de vídeo.
- O pacote `@github/copilot-sdk` foi marcado como obsoleto; o substituto indicado é `@microsoft/copilot-sdk`.
- O corte de resposta interrompe a geração, mas o que já foi gerado é cobrado.
- Não faz busca na web: responde apenas com o que o modelo sabe.

## Uso de IA

Projeto desenvolvido com auxílio de IA (Claude, da Anthropic).

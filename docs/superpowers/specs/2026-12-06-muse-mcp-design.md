# Design: `muse-mcp` — ponte MCP para a CLI do Muse Code

Data: 2026-12-06. Status: aguardando aprovação do desenho.

## 1. Intenção e por quê

Você quer usar a **assinatura** do Muse Code dentro de qualquer harness (OpenCode primeiro, Claude Code depois), sem pagar API e sem imitar cliente HTTP. O mecanismo é spawnar a CLI atestada (`muse`), que roda as próprias ferramentas e devolve o texto final. O harness orquestra com **qualquer modelo** — o modelo escolhido cuida dos prompts, do planejamento e da revisão; Opus é a sua preferência, não um requisito. Muse Spark 1.3 ou Wonder executam. A skill `muse-orchestration` já cobre a camada de planejamento — o que falta é a **tool executável**.

Três caminhos existem: `muse exec` (one-shot), `muse serve`/MSP (sessão persistente, streaming, cancel, aprovações) e API HTTP `api.meta.ai/v1` (PAYG, risco de attestation). Os dois primeiros usam assinatura.Este projeto começa no primeiro e deixa a costura para o segundo.

## 2. Goals

- Servidor MCP stdio único expondo `muse_exec`, `muse_status`, `muse_resume` e `muse_export`.
- Funcionar em OpenCode (`mcp.servers` local) e Claude Code (`.mcp.json` / plugin) com o **mesmo** núcleo.
- Sandbox ligada por padrão (`--disable-approval`); `--yolo` só por opt-in explícito do chamador, com aviso.
- Nunca reenviar um turno já submetido: falha vira `session_id` + instrução de `muse_resume`.
- Nenhum segredo no repo: credencial vem do login ambiental do Muse ou de `META_API_KEY`.
- Testes com um fake `muse` que emite JSONL — sem chamar a API real.

## 3. Non-goals

- Gateway HTTP estilo CLIProxyAPI (não queremos `api.meta.ai/v1`, nem chave PAYG, nem risco de ToS).
- Sessão MSP persistente no MVP (é a Fase 2; a costura de transporte já fica no desenho).
- Ponte de ferramentas Muse → harness no MVP: o Muse roda as ferramentas dele internamente; o harness recebe só o texto final.
- Armazenar credenciais, logs de prompt ou eventos brutos no repo.

## 4. Anti-goals (o que seria falha mesmo funcionando)

- `--yolo` aplicado silenciosamente, ou em checkout de PR/fork.
- `--disable-sandbox`, `--no-session-log`, `--trust-workspace`, `allowAll` ou `MUSE_ALLOW_UNSCOPED_READS` usados para "fazer passar".
- Reenviar um turno após timeout/erro e duplicar efeitos colaterais.
- Tool que engole `exit 1` como sucesso.

## 5. Restrições verificadas

- Muse Code 1.4.25; `muse --version`, `muse usage` (health check, sem inferência), `muse exec --list-models` para IDs reais. Default documentado: `muse-spark-1.2`. IDs de contribuição vistos: `muse-spark-1.3-contributor`, `muse-wonder-1.0-contributor`.
- `muse exec --json` emite JSONL; evento final `run_terminal` com `terminal: "completed"` e texto; deltas `run_output_delta`.
- Exit codes: `0` turno terminado (não = correto), `1` falha/cancelamento/teto de passos, `2` uso, `130/143` sinais.
- `--disable-approval` mantém sandbox; `--yolo` remove aprovação + sandbox e confia no workspace (`.git`, `.muse`, `.agents` read-only só com sandbox); `--disable-sandbox` remove confinamento e força egress total.
- Linux exige bubblewrap funcional e build não-musl para o sandbox; sem isso, comandos sandboxed falham como erro de ambiente.
- `--session-id <uuid>` retoma com mesmo UUID e mesmo cwd; mismatch exige `--allow-workspace-switch` (fora do MVP).
- `muse export --session <uuid> --out <json>` é determinístico e offline; `--yolo` não gera registros de aprovação.
- OpenCode V2: servidor local em `mcp.servers.<nome>` com `type: "local"`, `command: [...]`, `environment` com `{env:NOME}`; tool vira `<servidor>_<tool>` (ex.: `muse_muse_exec`). Code Mode é o default. A tool de MCP é uma tool normal para o modelo.

## 6. Abordagens consideradas

| Abordagem | Trade-off |
|---|---|
| **A. MCP-first (escolhida)** | Um núcleo, dois harnesses; tool aparece como `muse_muse_exec` no OpenCode e como tool MCP no Claude. Menos código duplicado; não é tool "nativa" do plugin OpenCode (para o modelo, sem diferença). |
| B. Plugin OpenCode primeiro | Melhor ergonomia nativa agora, mas exige extrair módulo compartilhado depois para MCP/Claude. |
| C. MSP persistente já | Streaming/cancel/aprovações em tempo real, mas muito mais trabalho e fingerprint do MSP sensível a versões 1.4.11–1.4.25. |

Escolha: **A**, porque o requisito é "funcionar em tudo como skill/MCP" e a Fase 2 pode trocar só o transporte.

## 7. O como decidido

### 7.1 Estrutura

```
/home/gusmunix/Developer/Workflow/muse-mcp/
  package.json            # type: module; deps @modelcontextprotocol/server, zod
  tsconfig.json
  src/
    index.ts              # entrypoint stdio do MCP
    server.ts             # registro das tools + instructions do servidor
    core/
      types.ts            # contratos das tools e do transporte
      command.ts          # resolveCommand(), buildExecArgs()  [de hermes]
      login.ts            # loginHealthy() via `muse usage`     [de hermes]
      exec.ts             # runExecCompletion(): spawn + JSONL  [de hermes]
      resume.ts           # retomada por session_id
      export.ts           # muse export
      redact.ts           # remove vars/chaves de mensagens de erro
  test/
    command.test.ts
    exec.test.ts
    no-resend.test.ts
  docs/superpowers/specs/2026-12-06-muse-mcp-design.md
  README.md               # instalação OpenCode/Claude + uso com skills
  opencode.example.jsonc
  .claude-plugin/plugin.json   # pacote Claude: MCP + skill muse-code
  LICENSE                 # MIT
```

### 7.2 Interfaces das tools

`muse_exec` — entrada:
```ts
{
  prompt: string,           // obrigatório
  cwd?: string,             // default: cwd do servidor MCP
  model?: string,           // default: modelo padrão da CLI; nunca chutar ID
  reasoning_effort?: "low" | "medium" | "high",
  max_model_steps?: number, // default 80
  contributor_mode?: "on" | "off",  // default "off" para reprodutibilidade
  yolo?: boolean,           // default false; true exige opt-in explícito
  timeout_ms?: number       // default 1_800_000 (30 min)
}
```
Saída:
```ts
{
  text: string,
  exit_code: number,
  session_id?: string,
  warning?: string,         // avisos quando yolo=true, etc.
  error_tail?: string       // stderr/stdout redigido, só em falha
}
```

`muse_status` — `{ version, login_healthy, models: string[], usage?: string }`.
`muse_resume` — como `muse_exec`, com `session_id` obrigatório no lugar de escolher nova sessão.
`muse_export` — `{ session_id, out?: string }` → caminho do JSON de auditoria.

### 7.3 Costura de transporte (prepara a Fase 2)

```ts
interface MuseTurn {
  run(input: TurnInput): Promise<TurnResult>;
}
```
`ExecTurn` implementa com `muse exec --json`. `MspTurn` (Fase 2) implementará com `muse serve`. As tools e os testes não mudam.

### 7.4 Regras de execução

1. Resolver binário: `MUSE_COMMAND` → `MUSE_BIN` → `shutil.which("muse")` equivalente em Node → `"muse"`; checar `muse --version`.
2. Health check via `muse usage` (0 = login ok, sem inferência).
3. Prompt em arquivo temporário, apagado no `finally`.
4. Args: `exec --json --disable-request-user-input --disable-approval --workspace <cwd> --prompt-file <tmp>` + `--model`, `--reasoning-effort`, `--max-model-steps`, `--contributor-mode off`. `--yolo` **substitui** `--disable-approval` apenas com `yolo: true`, e a resposta inclui `warning`.
5. Parsear JSONL: acumular `run_output_delta`; `run_terminal` com `terminal !== "completed"` é erro; texto final vem de `run_terminal`, fallback concatena deltas.
6. **Turn submetido ⇒ nunca reenviar.** Em timeout/erro, matar o processo, devolver `exit_code`, `error_tail` redigido e, se houver, `session_id` — nunca relançar automaticamente.
7. Redigir chaves (`META_API_KEY`, `MODEL_API_KEY`, tokens) de stderr antes de devolver.
8. Instruções do servidor MCP (entrarão no system prompt do OpenCode): usar `muse_status` antes de delegar; não chutar model IDs; checar exit code; rodar os testes do projeto antes de aceitar o texto; `--yolo` só com pedido explícito do usuário.

### 7.5 Integração

- OpenCode: `opencode.example.jsonc` com `mcp.servers.muse = { type: "local", command: ["node", "<path>/dist/index.js"] }`. O usuário roda `opencode mcp list` para confirmar; tools viram `muse_muse_exec`, `muse_muse_status`, etc.
- Claude Code: plugin fino com `.mcp.json` apontando o mesmo binário + skill `muse-code` empacotada; verificar formato exato na implementação.
- Skills: `muse-skills` (já publicado em `gustavomunix/muse-skills`) continua sendo a camada de decisão/orquestração; este repo é a camada de execução. `muse-orchestration` usa as tools para executar os lotes.

## 8. Respostas ao builder check (decisões registradas)

1. **`session_id`**: best-effort. Procurar em `payload.session_id` / `sessionId` do JSONL e depois em stderr; se ausente, devolver sem ID e sem promessa de resume. A garantia "turn submetido ⇒ nunca reenviar" vale mesmo sem ID: falha = devolver erro, nunca relançar.
2. **Schema JSONL**: portar o parser verificado de `/tmp/hermes-muse-code-exec/__init__.py:530-552` (`payload.kind`, `payload.text`, `payload.terminal`). Linhas não-JSON ou `kind` desconhecido são ignoradas; `run_terminal` com `terminal != "completed"` é erro; texto final vem de `run_terminal.text`, com fallback de deltas concatenados.
3. **`yolo: true`**: boolean explícito do chamador + `warning` na resposta é o gate inteiro. Sem inspeção de estado do git no MVP — quem define o que pode é o usuário/agente, conforme decidido na conversa.
4. **`muse usage`**: sempre informativo, nunca hard gate — um usuário PAYG com `META_API_KEY` pode não ter allowance de assinatura. `login_healthy` aparece em `muse_status`.
5. **Timeout local**: SIGTERM, 2s de graça, SIGKILL; `exit_code = 124` (convenção) quando o timeout mata o processo, com `timeout: true` no resultado.
6. **Binário/env**: `MUSE_COMMAND` e `MUSE_BIN` são **caminhos de executável**, não linhas de shell (evita injeção); fallback `which("muse")`. O child herda o ambiente do servidor MCP; o exemplo OpenCode usa `environment` com `{env:META_API_KEY}` apenas se o usuário quiser forçar a chave. Nada de `--trust-workspace` ou `MUSE_ALLOW_UNSCOPED_READS`.
7. **`muse_export`**: default em diretório temporário do SO; `out` só aceito fora do workspace; caminhos dentro do repo são recusados. Nunca versionar log bruto.
8. **Escopo do plugin Claude**: referenciar a skill publicada `gustavomunix/muse-skills` no README, sem fazer vendor (evita divergência de versão). Não alterar `muse-orchestration` neste projeto — fazer as tools serem usadas por ela é follow-up explícito.

## 9. O que fica para o builder (decisões permitidas)

- Versão exata de `@modelcontextprotocol/server` e `zod`, e shape final do `package.json` (usar a documentação atual da lib; SDK v2 usa `McpServer` de `@modelcontextprotocol/server`, `StdioServerTransport` de `@modelcontextprotocol/server/stdio` e `zod/v4`).
- Nome do pacote npm e se publicar (`muse-mcp` ou `@gustavomunix/muse-mcp`).
- Formato exato do plugin de Claude (`.mcp.json` vs `.claude-plugin/plugin.json`) — validar com a doc atual.
- Estratégia de build (tsc vs bun) e script `test`.
- Valor do timeout padrão se o benchmark local indicar outro.

## 10. Aceite

- `npm test` verde com fake `muse` (sem credencial real).
- `muse skills validate` não se aplica aqui; validar o MCP com `opencode mcp list` e uma chamada real de `muse_status` (sem inferência).
- Uma chamada `muse_exec` real, com prompt trivial e modelo explícito, confirmando JSONL → texto final e `exit_code`.
- Nenhum segredo, prompt ou log bruto versionado.

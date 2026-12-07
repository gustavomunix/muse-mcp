# HANDOFF — ponte MCP para Muse Code

Data: 2026-12-06. Estado: implementação completa e validada; **decisão de integração do branch ainda pendente** (merge local / PR / manter branch).

## 1. A ideia

Rodar a **assinatura do Muse Code dentro de qualquer harness** (OpenCode primeiro, Claude Code depois), sem pagar API e sem imitar cliente HTTP. O mecanismo é spawnar a CLI atestada (`muse`), que roda as próprias ferramentas e devolve o texto final. Quem orquestra é o modelo do harness — pode ser Opus, Sonnet ou outro; o modelo cuida dos prompts, planejamento e revisão. Muse Spark 1.3 / Wonder executam os lotes.

Existiam três caminhos para "Muse em outro harness":

| Caminho | Custo | Status aqui |
|---|---|---|
| `muse exec` (one-shot) | assinatura | **implementado no MVP** |
| `muse serve` / MSP (sessão persistente, streaming, cancel, aprovações) | assinatura | Fase 2 (costura `MuseTurn` já prevista) |
| API HTTP `api.meta.ai/v1` | pay-as-you-go | descartado (attestation/ToS duvidosa) |

Abordagem escolhida: **MCP-first** — um servidor MCP stdio único com as tools `muse_exec`, `muse_status`, `muse_resume`, `muse_export`. OpenCode e Claude Code consomem o mesmo núcleo. A camada de decisão/orquestração são as skills publicadas; este repo é a camada de execução.

### Por que MCP e não plugin (e quando o plugin seria melhor)

Não é dogma "MCP para tudo": é uma escolha de portabilidade.

| | MCP | Plugin nativo do OpenCode |
|---|---|---|
| Onde roda | qualquer harness que fale MCP (OpenCode, Claude Code, Cursor, Goose…) | só OpenCode; para Claude seria outro plugin |
| Como se registra | `mcp.servers.<nome>` / `opencode mcp add` | `plugins` no `opencode.jsonc` ou `.opencode/plugins/`, `Plugin.define` de `@opencode/plugin` |
| O que dá | tools (`<server>_<tool>`), prompts, resources, instructions, Code Mode | tools nativas (`ctx.tool.transform`), hooks, commands, agents, skills, transforms de provider/modelo/MCP, `ctx.permission.assert`, storage, TUI/GUI/RPC |
| Melhor para | uma tool reutilizável em vários harnesses | integração profunda no OpenCode (aprovação, hooks, comando `/muse`, sinal de cancel do tool executor) |

Neste projeto o MCP ganha porque a mesma tool precisa existir em OpenCode e Claude Code com um único núcleo. Se depois você quiser aprovação inside-OpenCode, hook de sessão ou comando próprio, um plugin fino pode envolver o núcleo sem reescrevê-lo — a doc do OpenCode mostra que `ctx.mcp.transform` registra/configura servidores MCP.

Documentação: `https://opencode.ai/docs/mcp-servers`, `https://opencode.ai/docs/build/plugins`, `https://opencode.ai/docs/build/plugins/server`, `https://opencode.ai/docs/plugins` e `https://code.claude.com/docs/en/plugins/components.md#mcp-servers`. A comparação das abordagens A/B/C também está em `docs/superpowers/specs/2026-12-06-muse-mcp-design.md`, seção 6.

## 2. Localizações

### Projeto implementado
- `/home/gusmunix/Developer/Workflow/muse-mcp/` — repo git, branch `feat/muse-mcp-mvp`, forkado de `main` em `67caa2b`.
- Design: `docs/superpowers/specs/2026-12-06-muse-mcp-design.md`
- Plano: `docs/superpowers/plans/2026-12-06-muse-mcp.md`
- Evidência de aceite real: `docs/reviews/2026-12-06-acceptance.md`
- Ledger completo (rulings, minors deferidos, revisões): `.superpowers/sdd/2026-12-06-muse-mcp/progress.md` (gitignored)
- Relatório da onda final de correções: `.superpowers/sdd/2026-12-06-muse-mcp/final-fix-report.md`

### Pacote de skills publicado
- `/home/gusmunix/Developer/Workflow/muse-skills/` — repo git próprio, `main`, publicado em `gustavomunix/muse-skills`.
- `skills/muse-orchestration/` — orquestração (copiada de `~/.agents/skills/muse-orchestration`, histórico original mantido lá).
- `skills/muse-code/` — skill enxuta de delegação via `muse exec`; `--yolo` é opção explícita do usuário.
- `skills/muse-code/references/harness-and-billing.md` — assinatura vs PAYG, configs de OpenCode/Codex/Claude, protocolos.
- Site: https://skills.sh/gustavomunix/muse-skills — instalar com `npx skills add gustavomunix/muse-skills`. (Pacote evoluiu depois deste handoff — ver §7.)

### Repos clonados em `/tmp/` (referência, não incorporados)
| Pasta | Remoto | Versão/licença | Papel |
|---|---|---|---|
| `/tmp/muse-acp` | `github.com/BrokkAi/muse-acp` | 0.27.0 / Apache-2.0 | Servidor ACP (stdio, v1/v2) que traduz ACP ↔ MSP. ~918 testes, `main.rs` ~18k linhas. Peça limpa: `crates/muse-msp-client` (sync, sem deps, `examples/session.rs`). Referência de semântica de sessão/aprovação. |
| `/tmp/hermes-muse-code-exec` | `github.com/pstarkgit/hermes-muse-code-exec` | Python / MIT | Provider do Hermes: `muse serve` (MSP) como primário, `muse exec --json` como fallback. Núcleo portátil em `__init__.py`: `resolve_command`:92, `login_healthy`:405, `run_exec_completion`:487, `_msp_turn`:728, parser JSONL:530-552. Foi a referência portada. |
| `/tmp/CLIProxyAPI` | `github.com/router-for-me/CLIProxyAPI` | Go 1.26.10 / MIT | Gateway HTTP `/v1/responses`, `/v1/chat/completions`, `/v1/messages` para ~15 upstreams, incluindo Meta. Não roda `muse exec`. Nota em `internal/runtime/executor/meta_executor.go:29-30`: header parity não satisfaz attestation de subscription key. **Não usar neste projeto.** |

### Sessão com os pensamentos originais
- `ses_db24e32d8ffe6avxYbvdZATyWZ` — "CLIProxyAPI, muse-acp e hermes-muse-code-exec". As mensagens foram extraídas para `/tmp/opencode/session-db24.txt`; o banco é `~/.local/share/opencode/opencode.db` (tabelas `session_v2`, `session_message`, `session_part`).

## 3. Estado técnico

- `npm test`: **48/48 passando**.
- Aceite com CLI real: `muse --version` 1.4.25; 9 model IDs listados; turno real `muse exec` com `muse-spark-1.2` (low, 2 passos) → texto "pong", exit 0; via MCP: `muse_status`, `muse_exec` e `muse_resume` na mesma sessão funcionaram.
- Descoberta importante: o `session_id` real vem no **envelope** como `stream: { kind: "session", id }`, não dentro de `payload`. O parser foi corrigido e a forma real está em fixture de teste.
- `opencode mcp add muse -- node <abs>/dist/index.js` → `opencode mcp list` mostra `✓ muse connected`. Um arquivo escrito à mão com o mesmo `mcp.servers.muse` antes mostrou "No MCP servers configured" — anomalia do service do OpenCode, não investigada. (Causa encontrada depois — ver §7.)
- `claude plugin validate .` passa com avisos cosméticos (sem author/ícone/linha de marketplace).

### Regras de comportamento da tool
- Sandbox ligada por padrão: `--disable-approval`. `--yolo` só com opt-in do chamador e devolve `warning`.
- Turn submetido **nunca é reenviado**: falha, timeout e cancel devolvem `session_id` + hint de `muse_resume`.
- Processo é spawnado em grupo (`detached`); timeout/cancel matam o grupo (SIGTERM → 2s → SIGKILL).
- `muse_export` recusa caminhos dentro de qualquer work tree git; default em tmpdir.
- Redação de segredos antes de qualquer truncamento de erro.

## 4. Como usar

```bash
cd /home/gusmunix/Developer/Workflow/muse-mcp
npm install && npm run build       # `prepare` já builda na instalação
opencode mcp add muse -- node "$PWD/dist/index.js"
opencode mcp list
```

Tools no OpenCode: `muse_muse_exec`, `muse_muse_status`, `muse_muse_resume`, `muse_muse_export`.
Instale as skills de decisão com `npx skills add gustavomunix/muse-skills`.

Claude Code: carregar como plugin local com `claude --plugin-dir <abs>/muse-mcp` (o manifesto declara o servidor MCP). Em instalação via marketplace, precisa de `npm install && npm run build` dentro do plugin.

## 5. Pendências e backlog

- **Decisão de integração** (resolvida 2026-12-06): merge `--no-ff` local em `main` (`ce5bc30`) + publicação em `gustavomunix/muse-mcp`. Branch `feat/muse-mcp-mvp` mantido para histórico.
- **Fase 2**: trocar `ExecTurn` por sessão MSP persistente via `crates/muse-msp-client` — ganha streaming, cancel em tempo real e aprovações. Fingerprint do MSP é sensível a versões 1.4.11–1.4.25.
- **Backlog de minors** (no ledger): neto que ignora SIGTERM após `exit`; `export` realpath só do `dirname` (symlink-file bypass); UUID de stderr em falha pode ser request id; dreno de 1s pode cortar stdout; `export` sem timeout; `TMPDIR` dentro de git work tree; redaction de Bearer/JWT; validação z.uuid de `session_id`; `max_model_steps` default; `ExecTurn` seam; `.superpowers/` no gitignore.
- Atualizar `muse-orchestration` para usar as novas tools é follow-up explícito (não feito neste repo).
- Não verificado: quota semanal/5h em uso intenso, Windows (PowerShell/UAC), MSP/Fase 2.

## 6. Rulings registrados (resumo)

Todos os `Ruling:` estão no ledger; os principais: alternância claude1/claude2 por task (Sonnet 5.5); `claude-usage` é dashboard sem saída por conta, então a alternância é determinística; `--yolo` é escolha explícita do usuário; `mcp.servers.muse` é o formato correto (confirmado pela CLI); findings do revisor sobre config foram adjudicados como errados; `#1` (session_id em falha) tem prioridade sobre o ruling antigo da Task 3; `exit 0` com texto vazio agora é falha estruturada; minors ficam no backlog, não bloqueiam merge. Cada ruling no ledger traz o custo se estiver errado.

## 7. Atualizações pós-handoff (noite de 2026-12-06, sessão Muse `blooming-astraea`)

### Skills publicadas evoluíram (4 commits, `ea162c2` → `8901f8b`)
- `5df8a39`: `MUSE_MODEL` (default standard `muse-spark-1.3`, `-contributor` só por opt-in explícito) + `MUSE_CONTRIBUTOR_MODE` (default `off`, fixado como `--contributor-mode` em todo run) no `muse-run.sh`; linha "MCP tools first" na skill `muse-code` (prefere tools `muse_*` quando o harness expõe, cai para shell quando não).
- `98854a0`: default de postura `--disable-approval` (sandbox ligada); `--yolo` só via `MUSE_MODE=--yolo`, para agentes que precisam commitar. README corrigido (antes dizia falsamente que ambas as skills usavam `--disable-approval`).
- `a7b32d0`: `templates/profile.env.example` (perfil env padrão, com `export`, `source` puro funciona) + validação no `muse-run.sh` (`MUSE_MODE`/`MUSE_CONTRIBUTOR_MODE` inválidos → exit 2).
- `8901f8b`: guarda de escopo — perfil é por run, **nunca** em `~/.zshrc`, para nada vazar para o `muse` normal.
- Verificado: `npx skills add gustavomunix/muse-skills` (não-interativo: `-y --agent '*'`) instalou do remoto com os novos defaults na cópia; `muse-run.sh` testado com stub (defaults, opt-ins, typos → exit 2). Sem cota gasta.
- Regra de escopo (vigente): `profile.env` por run; `environment` do MCP só carrega `MUSE_COMMAND` (o servidor ignora o resto — verificado no código); gosto pessoal (yolo+contributor) = perfil local privado com `source` por run, ou inline `MUSE_MODE=--yolo lote.sh ...`.

### Instalação MCP global — mistério resolvido
- `opencode mcp add` **sem** `--global` escreve no config **do projeto** (cwd da hora) — por isso o registro do aceite evaporou e o `list` mostrava "No MCP servers configured". Com `--global` vai para `~/.config/opencode/opencode.jsonc`.
- Instalado pelo usuário: `opencode mcp add --global muse -- node /home/gusmunix/Developer/Workflow/muse-mcp/dist/index.js` → `opencode mcp list` = `✓ muse connected`. Tools `muse_muse_*` aparecem em sessões novas.
- Servidor sondado via protocolo MCP direto: 4 tools, `muse_status` saudável (`login_healthy: true`, 9 modelos). `dist/` buildado via `npm install` (churn de 3 linhas no `package-lock.json` revertido).
- Nota: `opencode mcp list` de dentro de um sandbox pode dizer "No MCP servers configured" com o arquivo de config correto — artefato de sandbox/service, mesma família da anomalia antiga. O terminal do usuário é autoritativo.

### Revisão de ToS (fontes: `llms.txt` → coding-agents, muse-code/{auth,subscriptions,extending,permissions}, ToS e AUP)
- Tese confirmada: spawnar a CLI atestada **é** "use with the coding harness" (ToS §3.2); `muse exec` é a superfície headless documentada ("drive the agent from a script, a job, or a CI pipeline"); uso conta na cota (sem circumvention §10(xii)/§3.2); descarte do CLIProxyAPI correto (§3.2 + §10(i)).
- **Correção pendente (não aplicada):** a tabela do §1 diz `API HTTP api.meta.ai/v1 | PAYG | descartado (attestation/ToS duvidosa)` — mistura duas coisas. PAYG via `api.meta.ai` é o caminho oficial para harnesses terceiros (`coding-agents.md`), descartado aqui por **custo**, não ToS. Attestation/ToS duvidosa aplica-se a *subscription-over-HTTP* (padrão CLIProxyAPI). A skill (`harness-and-billing.md`) já traz o diagnóstico certo.
- Fase 2 MSP rebaixada de "amarela forte" para "amarela clara": `muse serve`, `muse schema` (exporta o wire schema!), `muse attach`, `muse acp` (ACP nativo — pode tornar o `muse-acp` de terceiros redundante) e `muse sessions`/`session-message` (JSON headless de verdade) existem na CLI 1.4.25, só não estão documentados no site.

### Cookbook mapeado (para a decisão terminal-A/B/C)
- Só interativo (sem superfície externa): `/goal`, `/loop`, controle de subagentes, workflows, side chats.
- Headless pronto para virar tool (direção A): `sessions --json` (+`--watch`), `session-message list/send`, `export` (pipe = não-interativo), `trace`, `usage`, `skills`, `sandbox`.
- O cookbook de audit valida o no-resend do MVP no princípio (intent sem terminal record → unknown, nunca replay). `muse exec --session-id` continua o resume headless recomendado (MVP escolheu certo).
- Fanout/goals funcionam **dentro** do `muse exec` via prompt (tools nativas do agente) — custo zero, skill-level; controle externo mid-run exigiria MSP/`attach` (spike em aberto). A receita multi-agent-orchestration roda em Hermes (terceiro) + PAYG: orquestrador agnóstico + executor Muse é padrão oficial.

### Publicação (mesma noite)
- Repo criado: `gustavomunix/muse-mcp` (público, default `main`), branches `main` + `feat/muse-mcp-mvp`, tópicos mcp/muse-code/opencode/claude-code.
- Integração: merge `--no-ff` local (`ce5bc30`); decisão pendente do §5 resolvida e registrada.
- Auditoria pré-push: sem segredos (hits do grep todos benignos); `.superpowers/` ignorado (confirmado via `check-ignore`); `dist/`, `node_modules/` fora. HANDOFF contém paths locais `/home/gusmunix/...` (aceito por ora; limpar se quiser).
- Decisão cita-vs-contém: a skill CITA o repo (link), não contém (evita arrastar código TS para `~/.agents/skills`). Citação publicada na skill (`86c36c7`: regra "MCP tools first" + parágrafo no README).
- Instalação canônica: clonar `muse-mcp` + `npm install` + `opencode mcp add --global muse -- node <checkout>/dist/index.js`; skills via `npx skills add gustavomunix/muse-skills`.

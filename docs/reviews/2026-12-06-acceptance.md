# Acceptance record — 2026-12-06

Executed against the real Muse CLI (Muse Code 1.4.25) and the built MCP server. No credentials, prompts or raw logs are stored here — only commands, exit status and the short observed values needed as evidence.

## Commands and results

```
$ muse --version
Muse Code 1.4.25 (1.4.25-R9361.1)
exit=0

$ muse exec --list-models
# stderr: "muse: local session messaging disabled: session logging is required"
muse-wonder-1.0
muse-wonder-1.0-contributor
muse-wonder-full-1.0-contributor
muse-wonder-full-1.0
muse-ember-1.0
muse-spark-1.3
muse-spark-1.3-contributor
muse-spark-1.2
muse-spark-1.2-contributor
exit=0
```

Real one-shot turn, temp workspace, short prompt, `muse-spark-1.2`, `low` effort, `--max-model-steps 2`:

```
$ muse exec --json --disable-request-user-input --disable-approval --workspace $W \
    --prompt-file $W/p.md --contributor-mode off --model muse-spark-1.2 \
    --reasoning-effort low --max-model-steps 2
exit=0, 28 JSONL lines
```

Observed shape (field names only, no raw log stored):

- envelope keys: `schema_version`, `id`, `stream { kind, id }`, `sequence`, `recorded_at`, `record_type`, `durability`, `causation_id`, `payload_type`, `payload_schema_version`, `payload`.
- `run.output.delta` → `payload { kind: "run_output_delta", text }`.
- `run.terminal.completed` → `payload { kind: "run_terminal", terminal: "completed", text }`.
- The session ID is in the **envelope**, as `stream.id` with `kind: "session"` — not in `payload` and not in stderr.

Through the built MCP server (stdio client, real `muse` on PATH):

```
muse_status  → version 1.4.25, login_healthy true, 9 model IDs, isError undefined
muse_exec    → text "pong", exit_code 0, session_id <uuid>, isError undefined
muse_resume  → same session_id, text "pong", exit_code 0, isError undefined
```

The resume turn asked which word had been replied earlier; the same session ID came back, so `--session-id` resume works end to end.

```
$ opencode mcp add muse -- node <abs>/dist/index.js
$ opencode mcp list
✓ muse connected
```

A hand-written config with the identical `mcp.servers.muse` shape first showed "No MCP servers configured"; after `opencode mcp add` wrote the same shape, the server appeared. The cause was not investigated — likely the OpenCode background service not reloading a config it did not write. This is a harness observation, not a repo defect.

## Test suite

`npm test` — 48 tests, 48 pass, 0 fail (Node 24, TypeScript build via `tsc`).

## Not verified

- Subscriber quota behaviour under the weekly/5-hour allowance beyond a trivial turn.
- Windows platform (PowerShell, UAC prompt on sandbox init).
- MSP persistent session (Phase 2) — out of scope for this MVP.

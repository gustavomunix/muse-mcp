# muse-mcp

MCP server (stdio) that lets agents such as OpenCode and Claude Code delegate work to the [Muse Code](https://github.com/gustavomunix/muse-skills) CLI (`muse exec`).

## Why a CLI and not HTTP

The bridge drives the installed `muse` binary instead of calling an HTTP API. The CLI already owns login, model routing, sessions and the sandbox, so the bridge reuses them and never handles API keys.

## Install

```bash
npm install
npm run build
```

The server runs with `node dist/index.js`. `tsc` does not mark the file executable; npm sets the executable bit on `bin` when the package is installed.

`muse` must be on `PATH`, or set `MUSE_COMMAND` (or `MUSE_BIN`) to its absolute path.

## OpenCode

```bash
opencode mcp add muse -- node /abs/path/to/muse-mcp/dist/index.js
opencode mcp list
```

Or copy [`opencode.example.jsonc`](opencode.example.jsonc) into your config and replace `<abs>`. It uses `mcp.servers.muse` with `type: "local"`, `command` and `environment` (`MUSE_COMMAND` via `{env:MUSE_COMMAND}`).

OpenCode names tools `<server>_<tool>`, so with the server called `muse` they appear as `muse_muse_exec`, `muse_muse_status`, `muse_muse_resume` and `muse_muse_export`.

## Claude Code

`.claude-plugin/plugin.json` declares the plugin `muse-code` and its local MCP server. The decision skill is published separately; install it with:

```bash
npx skills add gustavomunix/muse-skills
```

It is not vendored here.

## Tools

| Tool | Purpose |
| --- | --- |
| `muse_exec` | Run one `muse exec` turn. Sent exactly once, never retried. |
| `muse_status` | Muse version, login health and the model IDs to use. |
| `muse_resume` | Follow-up turn in an existing session (`session_id`). |
| `muse_export` | Export a session to a JSON file; paths inside the workspace are refused. |

`muse_exec` and `muse_resume` take `prompt`, and optionally `cwd`, `model`, `reasoning_effort` (`low|medium|high`), `max_model_steps`, `contributor_mode` (`on|off`, default `off`), `yolo` and `timeout_ms` (default 30 minutes). Results carry `text`, `exit_code`, `session_id` and, when relevant, `warning`, `error_tail` and `timeout`. Always check `exit_code`, and never guess a model ID: use only those from `muse_status`.

## Sandbox and `--yolo`

By default every run uses `--disable-approval` with the Muse sandbox active and `--disable-request-user-input`. Setting `yolo: true` switches to `--yolo`, which bypasses approvals and sandbox checks, and the result carries a warning. Use it only when the user explicitly asks.

## Relation to muse-skills

[`gustavomunix/muse-skills`](https://github.com/gustavomunix/muse-skills) is the decision skill (when and how to delegate to Muse). This repo is the execution layer.

## MVP limitations

- No MSP and no streaming of partial output; each tool returns when the turn ends.
- No tool bridge: Muse uses its own tools, and the host agent's tools are not exposed to it.

## License

MIT

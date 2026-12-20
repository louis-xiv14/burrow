# @burrow/core

The Burrow daemon. It listens on `127.0.0.1` only, receives Claude Code's **HTTP hooks**, turns them into a live stage state for Hopper, and pushes it over WebSocket to the floating Hopper and Mission Control. It never calls a model: **0 tokens**.

```bash
npm install && npm test   # 32 tests
npm start                 # 🦘 Burrow écoute sur http://127.0.0.1:47823
```

## What it does

| Part | File | Role |
|---|---|---|
| Events | `src/events.ts` | Normalises hook payloads (prompt, tool, file, command, errors, sub-agents, tasks) |
| Classifier | `src/classifier.ts` | French and English keyword rules → mission theme + subject (`"Corrige le bug du login"` → bugfix · login) |
| Sessions | `src/session.ts` | Live state per session: action, tasks, agents, stats, stuck detection, display tier 1/2/3 |
| Permissions | `src/permissions.ts` | Clickable Allow / Deny from the app. Never decides alone: no click → Claude Code's own dialog |
| Hooks config | `src/hooksConfig.ts` | Merges Burrow's hooks into `~/.claude/settings.json` without touching existing ones; uninstall restores the file exactly |
| Server | `src/server.ts` | `POST /hook`, `GET /api/state`, `POST /api/permissions/:id`, `GET /health`, WebSocket `/ws` |

## Display tiers

1. **Mini**: a question with no tools → small card only.
2. **Scene**: 1 to 3 quick tool calls → small animated scene.
3. **Mission Control**: a task list, a sub-agent, 4+ tool calls or 90 s of work → full scene + dashboard, opened automatically.

## Security

- Binds to `127.0.0.1` only; requests addressed to any other host name are refused (DNS-rebinding defence).
- Every hook and API call needs the token from `~/.burrow/config.json` (file mode 600), compared in constant time.
- WebSocket: token + allowed origins only (Burrow's own pages and the Tauri app).
- Request bodies capped at 2 MB, WebSocket messages at 64 KB.
- If Burrow is not running, Claude Code treats the failed hook as a non-blocking error and carries on normally.

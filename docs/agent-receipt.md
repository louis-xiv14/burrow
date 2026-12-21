# agent-receipt/0.1: an open format for what a coding agent really did

A coding agent's final message is a claim. A receipt is the record: what the agent was asked, which
files it changed, which commands ran and how they ended, what was approved automatically, and whether
"done" is backed by a test run after the last change. Any tool can write one; any reviewer, CI job or
dashboard can read one. Burrow writes one per task in `~/.burrow/receipts/` (Markdown for people,
JSON for tools).

## Fields

| Field | Type | Meaning |
|---|---|---|
| `format` | `"agent-receipt/0.1"` | Format and version. |
| `generator` | string | The tool that wrote the receipt (`"burrow"`). |
| `createdAt` | ISO 8601 | When the task ended. |
| `agent` | string | The coding agent: `claude-code`, `Codex`, `Cursor`… |
| `project` | string | Project folder name. |
| `task` | string | The request, as typed (may be empty if the user hides prompts). |
| `durationMs` | number | From the request to the end of the task. |
| `tokens` | number \| null | Tokens of the session, when the agent records them locally. |
| `verdict.status` | `proved` \| `unverified` \| `failed` \| `none` | `proved`: a test or check ran **after the last change** and passed. `unverified`: code changed, nothing ran after. `failed`: the last run failed. `none`: no code changed. |
| `verdict.score` | 0–100 \| null | Trust in "done": lowered by test tampering, unbacked claims, loops, off-topic changes. |
| `verdict.testsRun` | number | Test or check commands seen in the task. |
| `verdict.lastTestsOk` | boolean \| null | Result of the last one after the last change. |
| `files[]` | `{ path, sha256 }` | Files changed, with their content hash at the end of the task (null if deleted). |
| `commands[]` | `{ command, ok, autoApproved, at }` | Shell commands in order; `autoApproved` when a user rule answered the permission. |
| `tampering[]` | `{ kind, file, detail }` | `skip`, `assertions-removed`, `loosened`, `swallowed`, `excluded`, `snapshot`, `mocked-app`, `deleted`. |
| `warnings[]` | string | Human-readable findings (claims with nothing behind them, untested changed files…). |
| `evidence[]` | `{ at, source, text, ok }` | Proof added by other tools (CI, a verifier) through Burrow's evidence API. |
| `restorePoint` | git commit \| null | The project before the task: `git checkout <restorePoint> -- .` puts it back. |

## Rules for writers

1. Record, don't judge from the agent's words: a verdict comes from what ran, never from the final message.
2. "After the last change" is the test that matters: a pass before an edit proves nothing about the edit.
3. Hashes let a reviewer check that the files in the pull request are the ones the receipt describes.
4. Never put secrets in a receipt: commands are recorded as typed, so writers should mask tokens they recognise.

## Example

```json
{
  "format": "agent-receipt/0.1",
  "generator": "burrow",
  "createdAt": "2026-12-21T23:49:10Z",
  "agent": "claude-code",
  "project": "shop",
  "task": "Fix the rounding bug in the cart total and run the tests",
  "durationMs": 64000,
  "tokens": 118000,
  "verdict": { "status": "proved", "score": 100, "testsRun": 1, "lastTestsOk": true },
  "files": [{ "path": "/home/me/shop/src/cart.ts", "sha256": "9f2c…" }],
  "commands": [{ "command": "npm test", "ok": true, "autoApproved": true, "at": "2026-12-21T23:49:02Z" }],
  "tampering": [],
  "warnings": [],
  "evidence": [],
  "restorePoint": "4be1c0d2a9…"
}
```

The format is MIT-licensed like Burrow. Proposals for 0.2 are welcome in the issues.

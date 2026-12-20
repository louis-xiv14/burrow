import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "../server.js";
import { defaults } from "../config.js";
import { toolKind } from "../events.js";

async function boot() {
  const cfg = { ...defaults(), token: "t".repeat(48), port: 0, chatCards: "summary" as const };
  const srv = await startServer(cfg, { port: 0, home: null, openUrl: () => {} });
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`http://127.0.0.1:${srv.port}${path}`, { method: "POST", headers: { "X-Burrow-Token": cfg.token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  const state = async () => (await (await fetch(`http://127.0.0.1:${srv.port}/api/state`, { headers: { "X-Burrow-Token": cfg.token } })).json()) as { sessions: Array<Record<string, any>> };
  return { srv, post, state };
}

test("Codex events (Claude format) are followed and tagged", async () => {
  const { srv, post, state } = await boot();
  await post("/hook/codex", { hook_event_name: "UserPromptSubmit", session_id: "c1", cwd: "/x/api", prompt: "fix the login bug" });
  await post("/hook/codex", { hook_event_name: "PreToolUse", session_id: "c1", cwd: "/x/api", tool_name: "apply_patch", tool_input: { command: "*** Begin Patch" } });
  const s = (await state()).sessions.find((x) => x.sessionId === "codex:c1")!;
  assert.equal(s.source, "Codex"); assert.equal(s.project, "api"); assert.equal(s.action, "typing"); assert.equal(s.theme, "bugfix");
  const stop = await post("/hook/codex", { hook_event_name: "Stop", session_id: "c1", cwd: "/x/api" });
  assert.equal(stop.status, 204, "no Claude Code chat card for other tools");
  await srv.close();
});

test("Cursor: after-the-fact events still show a start and an end", async () => {
  const { srv, post, state } = await boot();
  await post("/hook/cursor", { hook_event_name: "beforeSubmitPrompt", conversation_id: "k", workspace_roots: ["/x/shop"], prompt: "add tests" });
  await post("/hook/cursor", { hook_event_name: "postToolUseFailure", conversation_id: "k", workspace_roots: ["/x/shop"], tool_name: "Shell", tool_input: { command: "npm test" }, error_message: "1 failing" });
  const s = (await state()).sessions.find((x) => x.sessionId === "cursor:k")!;
  assert.equal(s.source, "Cursor"); assert.equal(s.action, "failed"); assert.equal(s.stats.fail, 1); assert.equal(s.project, "shop");
  await srv.close();
});

test("Gemini CLI and Windsurf map to the same steps", async () => {
  const { srv, post, state } = await boot();
  await post("/hook/gemini", { hook_event_name: "BeforeTool", session_id: "g", cwd: "/x/site", tool_name: "write_file", tool_input: { file_path: "/x/site/index.html", content: "a\nb" } });
  await post("/hook/windsurf", { agent_action_name: "post_write_code", trajectory_id: "w", tool_info: { file_path: "/x/app/main.py", edits: [{ old_string: "a", new_string: "b\nc" }] } });
  const all = (await state()).sessions;
  const g = all.find((x) => x.sessionId === "gemini:g")!, w = all.find((x) => x.sessionId === "windsurf:w")!;
  assert.equal(g.action, "typing"); assert.equal(g.current.file, "/x/site/index.html");
  assert.equal(w.stats.add, 2); assert.equal(w.stats.del, 1); assert.equal(w.project, "app");
  assert.equal((await post("/hook/unknown", {})).status, 404);
  await srv.close();
});

test("tool names of every coding tool are recognised", () => {
  for (const [name, kind] of [["run_shell_command", "running"], ["apply_patch", "typing"], ["read_file", "reading"], ["view", "reading"], ["edit", "typing"], ["google_web_search", "browsing"], ["write_todos", "planning"]] as const) assert.equal(toolKind(name), kind);
});

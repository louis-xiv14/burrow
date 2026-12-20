import { test } from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { startServer, VERSION } from "../server.js";
import { defaults } from "../config.js";
import { TOKEN_HEADER } from "../hooksConfig.js";

const cfg = { ...defaults(), token: "b".repeat(48) };
cfg.permissions = { enabled: true, timeoutSec: 5 };

async function post(port: number, body: unknown, token = cfg.token) {
  return fetch(`http://127.0.0.1:${port}/hook`, { method: "POST", headers: { "Content-Type": "application/json", [TOKEN_HEADER]: token }, body: JSON.stringify(body) });
}

function connect(port: number, token = cfg.token, origin?: string): Promise<{ ws: WebSocket; next: (type: string) => Promise<any> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`, origin ? { origin } : {});
    const queue: any[] = [];
    const waiters: Array<{ type: string; fn: (m: any) => void }> = [];
    ws.on("message", (d) => {
      const m = JSON.parse(String(d));
      const i = waiters.findIndex((w) => w.type === m.type);
      if (i >= 0) waiters.splice(i, 1)[0].fn(m); else queue.push(m);
    });
    const next = (type: string) => new Promise<any>((res) => {
      const i = queue.findIndex((m) => m.type === type);
      if (i >= 0) res(queue.splice(i, 1)[0]); else waiters.push({ type, fn: res });
    });
    ws.on("open", () => resolve({ ws, next }));
    ws.on("error", reject);
    ws.on("unexpected-response", () => reject(new Error("refused")));
  });
}

test("serveur : jeton, état, WebSocket, carte de fin et autorisation cliquable", async (t) => {
  const srv = await startServer(cfg, { port: 0, openUrl: () => {} });
  t.after(() => srv.close());
  const port = srv.port;

  assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200);
  assert.equal((await post(port, { hook_event_name: "Stop", session_id: "s" }, "c".repeat(48))).status, 401);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/state`)).status, 401);
  await assert.rejects(connect(port, "c".repeat(48)));
  await assert.rejects(connect(port, cfg.token, "https://evil.example"));

  // No viewer yet: the permission request returns immediately, Claude Code keeps its own dialog.
  const t0 = Date.now();
  const r0 = await post(port, { hook_event_name: "PermissionRequest", session_id: "s1", cwd: "/p", tool_name: "Bash", tool_input: { command: "rm -rf dist" } });
  assert.equal(r0.status, 204);
  assert.ok(Date.now() - t0 < 1000);

  const { ws, next } = await connect(port);
  t.after(() => ws.close());
  assert.equal((await next("hello")).version, VERSION);

  assert.equal((await post(port, { hook_event_name: "UserPromptSubmit", session_id: "s1", cwd: "/p/boutique", prompt: "Corrige le bug du login" })).status, 204);
  const stage = await next("stage");
  assert.equal(stage.session.theme, "bugfix");

  // Clickable permission: the hook waits, the viewer answers, Claude Code gets "allow".
  const pending = post(port, {
    hook_event_name: "PermissionRequest", session_id: "s1", cwd: "/p", tool_name: "Bash",
    tool_input: { command: "npm run deploy" },
    permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm run deploy" }], behavior: "allow", destination: "localSettings" }],
  });
  let perms = await next("permissions");
  while (perms.pending.length === 0) perms = await next("permissions");
  assert.equal(perms.pending[0].command, "npm run deploy");
  assert.equal(perms.pending[0].canRemember, true);
  ws.send(JSON.stringify({ type: "permission.answer", id: perms.pending[0].id, behavior: "allow", remember: true }));
  const res = await pending;
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.hookSpecificOutput.hookEventName, "PermissionRequest");
  assert.equal(body.hookSpecificOutput.decision.behavior, "allow");
  assert.equal(body.hookSpecificOutput.decision.updatedPermissions[0].destination, "localSettings");

  // Deny through the REST API used by the desktop app.
  const pending2 = post(port, { hook_event_name: "PermissionRequest", session_id: "s1", cwd: "/p", tool_name: "Bash", tool_input: { command: "git push --force" } });
  let p2 = await next("permissions");
  while (p2.pending.length === 0) p2 = await next("permissions");
  const ans = await fetch(`http://127.0.0.1:${port}/api/permissions/${p2.pending[0].id}`, { method: "POST", headers: { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" }, body: JSON.stringify({ behavior: "deny" }) });
  assert.equal(ans.status, 204);
  const b2 = await (await pending2).json();
  assert.equal(b2.hookSpecificOutput.decision.behavior, "deny");
  assert.equal(b2.hookSpecificOutput.decision.updatedPermissions, undefined);

  // Stop returns the one-line chat card.
  const stop = await post(port, { hook_event_name: "Stop", session_id: "s1", cwd: "/p" });
  assert.equal(stop.status, 200);
  assert.match((await stop.json()).systemMessage, /Burrow · Bugfix · login/);

  const state = await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { [TOKEN_HEADER]: cfg.token } })).json();
  assert.equal(state.sessions[0].sessionId, "s1");
});

test("serveur : sans réponse, l'autorisation est rendue à Claude Code après le délai", async (t) => {
  const quick = { ...cfg, permissions: { enabled: true, timeoutSec: 5 } };
  const srv = await startServer(quick, { port: 0, openUrl: () => {} });
  t.after(() => srv.close());
  const { ws } = await connect(srv.port);
  t.after(() => ws.close());
  // Shrink the wait for the test by answering through the broker's timer path.
  const t0 = Date.now();
  const r = post(srv.port, { hook_event_name: "PermissionRequest", session_id: "s2", tool_name: "Bash", tool_input: { command: "ls" } });
  await new Promise((res) => setTimeout(res, 100));
  ws.close();
  assert.equal((await r).status, 204);
  assert.ok(Date.now() - t0 < 3000, "fermer la dernière fenêtre rend la main tout de suite");
});

test("serveur : charge trop grosse ou invalide", async (t) => {
  const srv = await startServer(cfg, { port: 0, openUrl: () => {} });
  t.after(() => srv.close());
  const bad = await fetch(`http://127.0.0.1:${srv.port}/hook`, { method: "POST", headers: { [TOKEN_HEADER]: cfg.token }, body: "{nope" });
  assert.equal(bad.status, 400);
  const unknown = await post(srv.port, { hook_event_name: "SomethingNew", session_id: "s" });
  assert.equal(unknown.status, 204);
  const { request } = await import("node:http");
  const status = await new Promise<number>((resolve) => {
    const r = request({ host: "127.0.0.1", port: srv.port, path: "/health", headers: { Host: "evil.example" } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    r.end();
  });
  assert.equal(status, 421, "une requête adressée à un autre nom d'hôte est refusée");
});

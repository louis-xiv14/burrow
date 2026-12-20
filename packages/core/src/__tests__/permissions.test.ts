import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionBroker, permissionResponse } from "../permissions.js";
import { normalize } from "../events.js";
import { startServer } from "../server.js";
import { defaults } from "../config.js";
import { TOKEN_HEADER } from "../hooksConfig.js";

const ev = normalize({ hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "ls" } })!;

test("sans clic dans le délai, Burrow ne décide rien", async () => {
  const b = new PermissionBroker();
  const t0 = Date.now();
  const r = await b.request(ev, { enabled: true, hasViewers: true, timeoutMs: 150 });
  assert.equal(r.answer, null);
  assert.ok(Date.now() - t0 >= 140);
  assert.equal(permissionResponse(r.answer), null);
  assert.equal(b.list().length, 0);
});

test("désactivé dans les réglages : réponse immédiate et vide", async () => {
  const r = await new PermissionBroker().request(ev, { enabled: false, hasViewers: true, timeoutMs: 5000 });
  assert.equal(r.answer, null);
});

test("« toujours autoriser » refusé si Claude Code n'a proposé aucune règle", async () => {
  const b = new PermissionBroker();
  const p = b.request(ev, { enabled: true, hasViewers: true, timeoutMs: 2000 });
  const id = b.list()[0].id;
  assert.equal(b.answer(id, { behavior: "allow", remember: true }), true);
  const r = await p;
  assert.equal(r.answer?.remember, false);
  assert.equal(b.answer(id, { behavior: "allow" }), false, "une réponse ne compte qu'une fois");
  assert.equal(b.answer("inconnu", { behavior: "allow" }), false);
});

test("les hooks d'observation répondent en quelques millisecondes", async (t) => {
  const cfg = { ...defaults(), token: "d".repeat(48) };
  const srv = await startServer(cfg, { port: 0, openUrl: () => {} });
  t.after(() => srv.close());
  const send = () => fetch(`http://127.0.0.1:${srv.port}/hook`, { method: "POST", headers: { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" }, body: JSON.stringify({ hook_event_name: "PreToolUse", session_id: "perf", tool_name: "Read", tool_input: { file_path: "/a.ts" } }) });
  for (let i = 0; i < 20; i++) await send();
  const times: number[] = [];
  for (let i = 0; i < 200; i++) { const t0 = performance.now(); await send(); times.push(performance.now() - t0); }
  times.sort((a, b) => a - b);
  const median = times[100];
  console.log(`# latence médiane d'un hook (aller-retour HTTP complet) : ${median.toFixed(2)} ms`);
  assert.ok(median < 5, `médiane ${median} ms`);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { startServer } from "../server.js";
import { defaults } from "../config.js";
import { TOKEN_HEADER } from "../hooksConfig.js";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "burrow-api-"));
  const ui = join(dir, "ui");
  mkdirSync(ui);
  writeFileSync(join(ui, "index.html"), "<h1>Mission Control</h1>");
  writeFileSync(join(ui, "app.html"), "<h1>App</h1>");
  writeFileSync(join(dir, "secret.txt"), "nope");
  const cfg = { ...defaults(), token: "e".repeat(48) };
  return { dir, ui, cfg };
}

const H = (cfg: { token: string }) => ({ [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" });

function rawGet(port: number, path: string): Promise<number> {
  return new Promise((resolve) => {
    const r = request({ host: "127.0.0.1", port, path }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    r.end();
  });
}

test("pages, réglages et apparence", async (t) => {
  const { dir, ui, cfg } = setup();
  const opened: string[] = [];
  const srv = await startServer(cfg, { port: 0, uiDir: ui, home: dir, openUrl: (u) => opened.push(u) });
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.port}`;

  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy") ?? "", /script-src 'self'/);
  assert.equal(await (await fetch(`${base}/app`)).text(), "<h1>App</h1>");
  assert.equal(await rawGet(srv.port, "/../secret.txt"), 404);
  assert.equal(await rawGet(srv.port, "/%2e%2e/secret.txt"), 404);
  assert.equal((await fetch(`${base}/api/run`, { method: "POST", headers: H(cfg), body: "{}" })).status, 404, "Burrow ne lance jamais Claude");

  assert.equal((await fetch(`${base}/api/config`)).status, 401);
  const conf = await (await fetch(`${base}/api/config`, { headers: H(cfg) })).json();
  assert.equal(conf.token, undefined, "le jeton n'est jamais renvoyé");
  assert.equal(conf.appearance.layout, "full");

  const upd = await (await fetch(`${base}/api/config`, { method: "PUT", headers: H(cfg), body: JSON.stringify({ sounds: false, port: 1234, token: "f".repeat(48), display: { toolsForMission: 6 }, appearance: { fur: "gris", layout: "scene", dashboard: { log: false }, wall: "pas-une-couleur" } }) })).json();
  assert.equal(upd.sounds, false);
  assert.equal(upd.display.toolsForMission, 6);
  assert.equal(upd.display.secondsForMission, 90, "les autres réglages restent");
  assert.equal(upd.port, cfg.port, "le port ne change pas depuis l'API");
  assert.equal(upd.appearance.fur, "gris");
  assert.equal(upd.appearance.layout, "scene");
  assert.equal(upd.appearance.dashboard.log, false);
  assert.equal(upd.appearance.dashboard.tasks, true);
  assert.equal(upd.appearance.wall, "prune", "une valeur inconnue est ignorée");
  assert.equal((await fetch(`${base}/api/config`, { headers: { [TOKEN_HEADER]: "f".repeat(48) } })).status, 401, "le jeton ne change pas");

  await fetch(`${base}/api/open`, { method: "POST", headers: H(cfg), body: "{}" });
  assert.match(opened[0], new RegExp(`^${base}/#t=e{48}$`));
});

test("Mission Control never opens by itself by default", async (t) => {
  const { cfg } = setup();
  assert.equal(cfg.display.autoOpen, false);
  cfg.display.autoOpen = true; // the opt-in still works, once per session
  const opened: string[] = [];
  const srv = await startServer(cfg, { port: 0, openUrl: (u) => opened.push(u) });
  t.after(() => srv.close());
  const hook = (b: object) => fetch(`http://127.0.0.1:${srv.port}/hook`, { method: "POST", headers: H(cfg), body: JSON.stringify({ session_id: "big", cwd: "/p", ...b }) });
  await hook({ hook_event_name: "UserPromptSubmit", prompt: "Corrige le bug du login" });
  assert.equal(opened.length, 0, "niveau 1 : rien ne s'ouvre");
  await hook({ hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_input: { todos: [{ content: "A", status: "pending" }] } });
  assert.equal(opened.length, 1);
  assert.match(opened[0], /\?s=big#t=/);
  await hook({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/p/a.ts" } });
  assert.equal(opened.length, 1);
});

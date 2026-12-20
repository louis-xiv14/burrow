import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProgressStore, levelFor, xpForLevel, recapText, dayKey } from "../progress.js";
import { SessionStore } from "../session.js";
import { loadConfig } from "../config.js";

test("levels grow with XP", () => {
  assert.equal(levelFor(0), 1);
  assert.equal(levelFor(xpForLevel(2)), 2);
  assert.equal(levelFor(xpForLevel(5) - 1), 4);
});

test("a finished task gives XP, counts the day and survives a restart", () => {
  const home = mkdtempSync(join(tmpdir(), "burrow-prog-"));
  const cfg = loadConfig(home);
  const store = new SessionStore(cfg);
  const prog = new ProgressStore(home);
  const at = Date.now();
  const ev = (o: Record<string, unknown>) => store.apply({ sessionId: "s1", at, cwd: "/x/shop", ...o } as never);
  ev({ hook: "SessionStart" });
  const s = ev({ hook: "UserPromptSubmit", prompt: "corrige le bug du panier" }).state;
  prog.begin(s);
  ev({ hook: "PreToolUse", tool: "Edit", file: "/x/shop/cart.ts", input: { file_path: "/x/shop/cart.ts", old_string: "a", new_string: "b\nc" } });
  ev({ hook: "PostToolUse", tool: "Edit", file: "/x/shop/cart.ts", ok: true, input: { file_path: "/x/shop/cart.ts", old_string: "a", new_string: "b\nc" } });
  const done = ev({ hook: "Stop" }).state;
  const e = prog.finish(done, at)!;
  assert.equal(e.gained, 10 + 1 + 2 + 5);
  const d = prog.today(at);
  assert.equal(d.tasks, 1); assert.equal(d.files, 1); assert.equal(d.add, 2); assert.equal(d.projects.shop, 1);
  assert.equal(prog.get().streak, 1);
  assert.match(recapText(d, prog.get()), /1 task .* \+2 −1 lines .*mostly shop/);
  const again = new ProgressStore(home);
  assert.equal(again.get().xp, 18);
  assert.equal(again.day(dayKey(at))?.tasks, 1);
});

test("levels give no items; every 50 levels Hopper grows, then gets a family", () => {
  const prog = new ProgressStore();
  const s = { sessionId: "a", prompt: "x", theme: "general", project: "p", stats: { tools: 0, fail: 0, add: 0, del: 0, filesEdited: 0, promptAt: null } } as never;
  let last = null;
  for (let i = 0; i < 4; i++) { prog.begin(s); last = prog.finish(s); }
  assert.equal(prog.get().level, 2);
  assert.deepEqual(prog.get().unlocked, [], "no item at ordinary levels");
  assert.ok(last);
  for (let i = 0; i < 6200; i++) prog.click(i * 1000);
  assert.ok(prog.get().level >= 50);
  assert.ok(prog.get().unlocked.includes("grow"), "Hopper grows at level 50");
  assert.ok(!prog.get().unlocked.includes("partner"));
});

test("the daemon writes in the user's language, English by default", async () => {
  const { loadLocales, tr, resolveLang } = await import("../i18n.js");
  const { fileURLToPath } = await import("node:url");
  const ui = join(fileURLToPath(new URL(".", import.meta.url)), "../../../ui/public");
  assert.equal(tr("en", "msg.waiting"), "Claude is waiting for you");
  loadLocales(ui);
  assert.equal(tr("fr", "msg.task", { x: "login" }), "Tâche : login");
  assert.equal(tr("ja", "theme.deploy"), "デプロイ");
  assert.equal(resolveLang("es-MX"), "es");
  assert.equal(resolveLang("xx"), resolveLang("auto"));
});

test("the day's recap follows activity, clicks and running tasks", () => {
  const p = new ProgressStore();
  const t0 = new Date(2026, 11, 20, 15, 0, 0).getTime();
  p.touch(t0); p.touch(t0 + 60_000); p.touch(t0 + 120_000);
  p.touch(t0 + 120_000 + 30 * 60_000);          // after a long break: not counted
  assert.equal(p.today(t0).activeMs, 120_000);
  p.click(t0 + 200_000);
  assert.equal(p.today(t0).xp, 10);
  const store = new SessionStore(loadConfig(mkdtempSync(join(tmpdir(), "burrow-live-"))));
  const s = store.apply({ sessionId: "live", at: t0, cwd: "/x/app", hook: "UserPromptSubmit", prompt: "go" } as never).state;
  p.begin(s);
  s.stats.tools = 4; s.stats.add = 12; s.stats.filesEdited = 2;
  const live = p.live([s], t0);
  assert.equal(live.tools, 4); assert.equal(live.add, 12); assert.equal(live.files, 2);
  assert.equal(p.today(t0).tools, 0);           // the stored day only changes when the task ends
});

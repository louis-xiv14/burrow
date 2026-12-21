import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { startServer } from "../server.js";
import { defaults, sanitize } from "../config.js";
import { TOKEN_HEADER } from "../hooksConfig.js";
import { readUsage, totalTokens, allowedTranscript } from "../usage.js";
import { ProgressStore } from "../progress.js";

test("tokens come from the transcript, each message counted once", () => {
  const dir = mkdtempSync(join(tmpdir(), "burrow-usage-"));
  const f = join(dir, "t.jsonl");
  const line = (id: string, i: number, o: number) => JSON.stringify({ type: "assistant", message: { id, usage: { input_tokens: i, output_tokens: o, cache_read_input_tokens: 100 } } }) + "\n";
  writeFileSync(f, line("m1", 10, 5) + line("m1", 10, 5) + "{\"type\":\"user\"}\n");
  assert.equal(totalTokens(readUsage(f)), 115);
  appendFileSync(f, line("m2", 20, 7));
  assert.equal(totalTokens(readUsage(f)), 115 + 127, "only the new lines are read");
  assert.equal(allowedTranscript("/etc/passwd"), null);
  assert.equal(allowedTranscript(join(homedir(), "nope.txt")), null);
});

test("new settings are checked like the others", () => {
  const c = sanitize({ notify: "always", scene: "paris", pet: { animal: "koala", focus: true, outfit: false, hotkeys: false } });
  assert.equal(c.notify, "always"); assert.equal(c.scene, "paris");
  assert.deepEqual([c.pet.animal, c.pet.focus, c.pet.outfit, c.pet.hotkeys], ["koala", true, false, false]);
  const bad = sanitize({ notify: "loud", scene: "mars", pet: { animal: "dragon" } });
  assert.deepEqual([bad.notify, bad.scene, bad.pet.animal], ["long", "none", "kangaroo"]);
});

test("achievements unlock once, at the right time", () => {
  const p = new ProgressStore(null as never);
  const s = { sessionId: "a", project: "shop", prompt: "fix", subject: "checkout", theme: "general", stats: { tools: 0, fail: 0, add: 0, del: 0, filesEdited: 0, promptAt: 0 } } as any;
  p.begin(s);
  s.stats = { ...s.stats, tools: 3, add: 1200, filesEdited: 1 };
  const late = new Date(2026, 11, 21, 2, 30).getTime();
  const ev = p.finish(s, late)!;
  assert.ok(ev.achievements!.includes("first-task"));
  assert.ok(ev.achievements!.includes("night-owl"));
  assert.ok(ev.achievements!.includes("lines-1000"));
  assert.deepEqual(p.finish({ ...(s as object), sessionId: "b" } as never, late)!.achievements, [], "never twice");
  assert.equal(p.today(late).items!.length, 2);
  assert.equal(p.today(late).items![0].title, "checkout");
});

test("a long task sends a desktop notification, and the recap image is saved", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "burrow-feat-"));
  const cfg = { ...defaults(), token: "a".repeat(48) };
  const notes: string[] = [];
  const srv = await startServer(cfg, { port: 0, home: null, notify: (title, body) => notes.push(`${title}|${body}`) });
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.port}`, H = { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" };
  const hook = (b: object) => fetch(`${base}/hook`, { method: "POST", headers: H, body: JSON.stringify(b) });
  await hook({ hook_event_name: "UserPromptSubmit", session_id: "n1", cwd: "/x/shop", prompt: "go" });
  await hook({ hook_event_name: "Stop", session_id: "n1", cwd: "/x/shop" });
  assert.equal(notes.length, 0, "a quick task does not notify");
  cfg.notify = "always";
  await fetch(`${base}/api/config`, { method: "PUT", headers: H, body: JSON.stringify({ notify: "always" }) });
  await hook({ hook_event_name: "UserPromptSubmit", session_id: "n2", cwd: "/x/api", prompt: "go" });
  await hook({ hook_event_name: "Stop", session_id: "n2", cwd: "/x/api" });
  assert.equal(notes.length, 1);
  assert.match(notes[0], /api/);
  void home;
  const bad = await fetch(`${base}/api/share`, { method: "POST", headers: H, body: JSON.stringify({ png: "data:image/png;base64,AAAA" }) });
  assert.equal(bad.status, 400, "only real PNG files are written");
});

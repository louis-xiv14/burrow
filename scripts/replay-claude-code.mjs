// Replays a Claude Code session into Burrow with the exact hook payloads Claude Code sends.
// No model is called: zero tokens. On macOS, set BURROW_SHOTS=1 to save screenshots of Hopper.
import { readFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const cfg = JSON.parse(readFileSync(join(homedir(), ".burrow", "config.json"), "utf8"));
const base = `http://127.0.0.1:${cfg.port}`;
const H = { "X-Burrow-Token": cfg.token, "Content-Type": "application/json" };
const sid = "replay-" + Date.now().toString(36);
const cwd = process.cwd();
const out = join(process.cwd(), "test-shots");
const shots = process.platform === "darwin" && process.env.BURROW_SHOTS === "1";
if (shots) mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hook = (b, wait = true) => { const p = fetch(`${base}/hook`, { method: "POST", headers: H, body: JSON.stringify({ session_id: sid, transcript_path: "/tmp/x.jsonl", cwd, ...b }) }); return wait ? p.then((r) => r.status) : p; };
const bounds = shots ? execSync(`osascript -e 'tell application "Finder" to get bounds of window of desktop'`).toString().trim().split(", ").map(Number) : [];
const shot = (n) => shots && execSync(`screencapture -x -R ${bounds[2] - 460},${bounds[3] - 340},460,340 "${join(out, n + ".png")}"`);
const log = (s) => console.log(new Date().toISOString().slice(11, 19), s);
const tool = async (name, input, ok = true, error) => {
  const id = "toolu_" + Math.random().toString(36).slice(2, 10);
  await hook({ hook_event_name: "PreToolUse", tool_name: name, tool_input: input, tool_use_id: id });
  await sleep(1800);
  await hook(ok ? { hook_event_name: "PostToolUse", tool_name: name, tool_input: input, tool_use_id: id, tool_response: {} }
                : { hook_event_name: "PostToolUseFailure", tool_name: name, tool_input: input, tool_use_id: id, error });
};

log("SessionStart"); console.log(" status", await hook({ hook_event_name: "SessionStart", source: "startup" }));
await sleep(1500);
log("UserPromptSubmit"); await hook({ hook_event_name: "UserPromptSubmit", prompt: "corrige le bug du login et ajoute un test" });
await sleep(1500); shot("1-prompt");
await hook({ hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_input: { todos: [
  { content: "Trouver le bug du login", status: "in_progress" }, { content: "Corriger auth.ts", status: "pending" }, { content: "Ajouter un test", status: "pending" } ] } });
await hook({ hook_event_name: "PostToolUse", tool_name: "TodoWrite", tool_input: {} });
log("Read"); await tool("Read", { file_path: join(cwd, "src/auth.ts") });
log("Grep"); await tool("Grep", { pattern: "validateToken" });
log("Edit"); const edit = { file_path: join(cwd, "src/auth.ts"), old_string: "if (token = null)", new_string: "if (token === null) {\n  return false;\n}" };
const eid = "toolu_edit1";
await hook({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: edit, tool_use_id: eid });
await sleep(1200); shot("2-edit");
await hook({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: edit, tool_use_id: eid, tool_response: {} });
await hook({ hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_input: { todos: [
  { content: "Trouver le bug du login", status: "completed" }, { content: "Corriger auth.ts", status: "completed" }, { content: "Ajouter un test", status: "in_progress" } ] } });
await hook({ hook_event_name: "PostToolUse", tool_name: "TodoWrite", tool_input: {} });
log("Subagent"); await hook({ hook_event_name: "SubagentStart", agent_id: "ag1", agent_type: "test-writer" });
await tool("Write", { file_path: join(cwd, "src/auth.test.ts"), content: "test('login', () => {\n  expect(true).toBe(true);\n});\n" });
await sleep(400); shot("3-subagent");
await hook({ hook_event_name: "SubagentStop", agent_id: "ag1", agent_type: "test-writer", last_assistant_message: "Test écrit" });
log("Bash fail"); await tool("Bash", { command: "npm test" }, false, "Exit code 1\n1 failing");
await sleep(600); shot("4-fail");
log("PermissionRequest");
const permP = hook({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm install --save-dev vitest" } }, false);
await sleep(1500); shot("5-permission");
const st = await (await fetch(`${base}/api/state`, { headers: H })).json();
const p = st.permissions.find((x) => x.sessionId === sid);
log("pending permission: " + (p ? p.id : "none") + " → clicking Autoriser via the API");
if (p) await fetch(`${base}/api/permissions/${p.id}`, { method: "POST", headers: H, body: JSON.stringify({ behavior: "allow" }) });
const pr = await permP; console.log(" Claude Code would receive:", pr.status, await pr.text());
log("Bash ok"); await tool("Bash", { command: "npm test" });
await hook({ hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_input: { todos: [
  { content: "Trouver le bug du login", status: "completed" }, { content: "Corriger auth.ts", status: "completed" }, { content: "Ajouter un test", status: "completed" } ] } });
await hook({ hook_event_name: "PostToolUse", tool_name: "TodoWrite", tool_input: {} });
log("Stop"); await hook({ hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "Bug corrigé, test ajouté." });
await sleep(800); shot("6-done");
const after = await (await fetch(`${base}/api/recap`, { headers: H })).json();
console.log(" recap:", after.text);
await sleep(4000);
await hook({ hook_event_name: "SessionEnd", reason: "other" });
log("SessionEnd — fini");

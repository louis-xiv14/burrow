#!/usr/bin/env node
// burrow-hook relay: other coding tools (Codex, Copilot CLI, Cursor, Gemini CLI, Windsurf) run hook
// commands with the event on stdin. This forwards it to the local Burrow daemon and prints the
// answer the tool expects. It never blocks the tool: if Burrow is off, it answers "no opinion".
//   node relay.js <codex|copilot|cursor|gemini|windsurf>
import { loadConfig, TOKEN_HEADER, SOURCES } from "@burrow/core";

const source = process.argv[2] ?? "";

/** What each tool needs on stdout when Burrow has nothing to say. */
function neutral(event: string): string {
  if (source === "gemini") return "{}";
  if (source === "cursor" && event === "beforeSubmitPrompt") return JSON.stringify({ continue: true });
  return "";
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  return new Promise((resolve) => {
    let data = "";
    const done = () => resolve(data);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => { data += c; if (data.length > 2_000_000) { process.stdin.destroy(); done(); } });
    process.stdin.on("end", done);
    process.stdin.on("error", done);
    setTimeout(done, 3000).unref();
  });
}

async function main() {
  const text = await readStdin();
  let event = "";
  try { const j = JSON.parse(text); event = String(j.hook_event_name ?? j.agent_action_name ?? ""); } catch { /* not JSON */ }
  if (!(SOURCES as readonly string[]).includes(source) || !text) { process.stdout.write(neutral(event)); return; }
  try {
    const cfg = loadConfig();
    const waitsForUser = event === "PermissionRequest";
    const r = await fetch(`http://127.0.0.1:${cfg.port}/hook/${source}`, {
      method: "POST",
      headers: { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" },
      body: text,
      signal: AbortSignal.timeout(waitsForUser ? (cfg.permissions.timeoutSec + 3) * 1000 : 2000),
    });
    const body = r.status === 200 ? await r.text() : "";
    process.stdout.write(body || neutral(event));
  } catch {
    process.stdout.write(neutral(event));
  }
}

main().finally(() => process.exit(0));

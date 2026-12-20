// Hooks for the other AI coding tools. Each tool found on the computer gets Burrow's relay in its
// own hooks file; existing hooks are kept, a backup is made, and uninstall removes only Burrow's.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type ToolId = "codex" | "copilot" | "cursor" | "gemini" | "windsurf" | "opencode";
export interface ToolResult { tool: ToolId; name: string; status: "added" | "skipped" | "unreadable"; note?: string }

const home = () => homedir();
const codexHome = () => process.env.CODEX_HOME ?? join(home(), ".codex");
const copilotHome = () => process.env.COPILOT_HOME ?? join(home(), ".copilot");

/** Where each tool keeps its user-level hooks, and the folder that tells us it is installed. */
const TOOLS: Record<ToolId, { name: string; marker: () => string; file: () => string }> = {
  codex: { name: "Codex", marker: codexHome, file: () => join(codexHome(), "hooks.json") },
  copilot: { name: "Copilot CLI", marker: copilotHome, file: () => join(copilotHome(), "hooks", "burrow.json") },
  cursor: { name: "Cursor", marker: () => join(home(), ".cursor"), file: () => join(home(), ".cursor", "hooks.json") },
  gemini: { name: "Gemini CLI", marker: () => join(home(), ".gemini"), file: () => join(home(), ".gemini", "settings.json") },
  windsurf: { name: "Windsurf", marker: () => join(home(), ".codeium", "windsurf"), file: () => join(home(), ".codeium", "windsurf", "hooks.json") },
  opencode: { name: "OpenCode", marker: () => join(home(), ".config", "opencode"), file: () => join(home(), ".config", "opencode", "plugins", "burrow.js") },
};

export const isBurrowCommand = (c: unknown) => typeof c === "string" && c.includes("relay.js") && /burrow/i.test(c);

function readJson(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return {};
  try {
    const v = JSON.parse(readFileSync(path, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.burrow-tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, path);
}

function backupOnce(path: string) {
  if (existsSync(path) && !existsSync(`${path}.bak-burrow`)) copyFileSync(path, `${path}.bak-burrow`);
}

/** Removes Burrow's entries from a hooks object of either shape (grouped like Claude, or flat like Cursor). */
function stripBurrow(hooks: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [ev, list] of Object.entries(hooks)) {
    if (!Array.isArray(list)) { out[ev] = list; continue; }
    const kept = list
      .map((g) => {
        if (g && typeof g === "object" && Array.isArray((g as { hooks?: unknown[] }).hooks)) {
          const inner = (g as { hooks: Record<string, unknown>[] }).hooks.filter((h) => !isBurrowCommand(h?.command));
          return inner.length ? { ...(g as object), hooks: inner } : null;
        }
        const e = g as Record<string, unknown>;
        return isBurrowCommand(e?.command) || isBurrowCommand(e?.bash) ? null : g;
      })
      .filter(Boolean);
    if (kept.length) out[ev] = kept;
  }
  return out;
}

export function installTools(node: string, relayJs: string, permissionSec: number): ToolResult[] {
  const cmd = (src: string) => `"${node}" "${relayJs}" ${src}`;
  const results: ToolResult[] = [];
  for (const id of Object.keys(TOOLS) as ToolId[]) {
    const t = TOOLS[id];
    if (!existsSync(t.marker())) continue;
    const path = t.file();
    try {
      if (id === "opencode") { writeOpencodePlugin(path); results.push({ tool: id, name: t.name, status: "added" }); continue; }
      if (id === "copilot") {
        const ev = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SubagentStart", "SubagentStop", "Stop", "SessionEnd"];
        const hooks = Object.fromEntries(ev.map((e) => [e, [{ type: "command", bash: cmd("copilot"), powershell: `& ${cmd("copilot")}`, timeoutSec: 10 }]]));
        writeJson(path, { version: 1, hooks });
        results.push({ tool: id, name: t.name, status: "added" });
        continue;
      }
      const cur = readJson(path);
      if (cur === null) { results.push({ tool: id, name: t.name, status: "unreadable", note: path }); continue; }
      backupOnce(path);
      const hooks = stripBurrow((cur.hooks && typeof cur.hooks === "object" ? cur.hooks : {}) as Record<string, unknown>);
      const add = (ev: string, entry: unknown) => { hooks[ev] = [...((hooks[ev] as unknown[]) ?? []), entry]; };
      if (id === "codex") {
        for (const ev of ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SubagentStart", "SubagentStop", "PreCompact", "Stop", "SessionEnd"]) add(ev, { hooks: [{ type: "command", command: cmd("codex"), timeout: 10 }] });
        add("PermissionRequest", { hooks: [{ type: "command", command: cmd("codex"), timeout: permissionSec + 5 }] });
        writeJson(path, { ...cur, hooks });
        results.push({ tool: id, name: t.name, status: "added", note: "codex-trust" });
      } else if (id === "cursor") {
        for (const ev of ["sessionStart", "beforeSubmitPrompt", "postToolUse", "postToolUseFailure", "subagentStop", "stop", "sessionEnd"]) add(ev, { command: cmd("cursor"), timeout: 10 });
        writeJson(path, { ...cur, version: cur.version ?? 1, hooks });
        results.push({ tool: id, name: t.name, status: "added" });
      } else if (id === "gemini") {
        for (const ev of ["SessionStart", "BeforeAgent", "AfterAgent", "Notification", "SessionEnd"]) add(ev, { hooks: [{ type: "command", command: cmd("gemini"), name: "burrow", timeout: 5000 }] });
        for (const ev of ["BeforeTool", "AfterTool"]) add(ev, { matcher: ".*", hooks: [{ type: "command", command: cmd("gemini"), name: "burrow", timeout: 5000 }] });
        writeJson(path, { ...cur, hooks });
        results.push({ tool: id, name: t.name, status: "added" });
      } else if (id === "windsurf") {
        for (const ev of ["pre_user_prompt", "post_read_code", "post_write_code", "post_run_command", "post_mcp_tool_use", "post_cascade_response"]) add(ev, { command: cmd("windsurf"), show_output: false });
        writeJson(path, { ...cur, hooks });
        results.push({ tool: id, name: t.name, status: "added" });
      }
    } catch (e) {
      results.push({ tool: id, name: t.name, status: "skipped", note: (e as Error).message });
    }
  }
  return results;
}

export function uninstallTools(): string[] {
  const removed: string[] = [];
  for (const id of Object.keys(TOOLS) as ToolId[]) {
    const t = TOOLS[id], path = t.file();
    if (!existsSync(path)) continue;
    if (id === "copilot" || id === "opencode") { unlinkSync(path); removed.push(t.name); continue; }
    const cur = readJson(path);
    if (!cur || !cur.hooks || typeof cur.hooks !== "object") continue;
    const before = JSON.stringify(cur.hooks);
    const hooks = stripBurrow(cur.hooks as Record<string, unknown>);
    if (JSON.stringify(hooks) === before) continue;
    const next: Record<string, unknown> = { ...cur, hooks };
    if (!Object.keys(hooks).length) delete next.hooks;
    writeJson(path, next);
    removed.push(t.name);
  }
  return removed;
}

/** OpenCode loads JavaScript plugins: this one sends Claude-format events to Burrow. */
function writeOpencodePlugin(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const burrowHome = process.env.BURROW_HOME ?? join(homedir(), ".burrow");
  writeFileSync(path, `// Burrow plugin for OpenCode: Hopper acts out what the agent does. Written by Burrow's installer.
import { readFileSync } from "node:fs";
const cfgPath = ${JSON.stringify(join(burrowHome, "config.json"))};
const send = async (body) => {
  try {
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    await fetch(\`http://127.0.0.1:\${cfg.port}/hook/opencode\`, { method: "POST", headers: { "X-Burrow-Token": cfg.token, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(1500) });
  } catch {}
};
export const Burrow = async ({ directory }) => ({
  "chat.message": async (input, output) => { const text = (output?.parts ?? []).map((p) => p.text ?? "").join(" ").trim(); if (text) await send({ hook_event_name: "UserPromptSubmit", session_id: input.sessionID, cwd: directory, prompt: text }); },
  "tool.execute.before": async (input, output) => { await send({ hook_event_name: "PreToolUse", session_id: input.sessionID, cwd: directory, tool_name: input.tool, tool_input: output?.args ?? {} }); },
  "tool.execute.after": async (input, output) => { await send({ hook_event_name: "PostToolUse", session_id: input.sessionID, cwd: directory, tool_name: input.tool, tool_input: {}, tool_response: {} }); },
  event: async ({ event }) => {
    if (event.type === "session.idle") await send({ hook_event_name: "Stop", session_id: event.properties?.sessionID, cwd: directory });
    if (event.type === "session.created") await send({ hook_event_name: "SessionStart", session_id: event.properties?.info?.id, cwd: directory, source: "startup" });
  },
});
`);
}

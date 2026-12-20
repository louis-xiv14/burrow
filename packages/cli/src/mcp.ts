#!/usr/bin/env node
// Burrow connector for the Claude apps (Claude Desktop chats and other MCP hosts).
// Chats run on Anthropic's servers and expose no hooks, so Claude itself reports each task
// through these three tools; they are turned into the same events Claude Code's hooks send,
// and Hopper acts them out. Plain JSON-RPC over stdio, no dependencies. Never blocks Claude:
// every call answers "ok" even when Burrow is not running.
import { createInterface } from "node:readline";
import { loadConfig, VERSION, TOKEN_HEADER } from "@burrow/core";

const KINDS = ["reading", "searching", "writing", "running", "browsing", "delegating", "planning", "thinking"] as const;
type Kind = (typeof KINDS)[number];
const TOOL_FOR: Record<Kind, string> = {
  reading: "Read", searching: "Grep", writing: "Write", running: "Bash",
  browsing: "WebSearch", delegating: "Task", planning: "TodoWrite", thinking: "",
};

let session: string | null = null;
let lastTool: string | null = null;
let lastInput: Record<string, unknown> = {};
const agents = new Map<string, string>();

async function post(event: Record<string, unknown>, sid: string | null = session) {
  try {
    const cfg = loadConfig();
    await fetch(`http://127.0.0.1:${cfg.port}/hook`, {
      method: "POST",
      headers: { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: "/Claude", ...event, session_id: sid }),
      signal: AbortSignal.timeout(1500),
    });
  } catch { /* Burrow is off: nothing to show, and Claude must not notice. */ }
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : undefined);

async function closeTool(ok = true, error?: string) {
  if (!lastTool) return;
  await post({ hook_event_name: ok ? "PostToolUse" : "PostToolUseFailure", tool_name: lastTool, tool_input: lastInput, ...(ok ? {} : { error: error || "failed" }) });
  lastTool = null;
}

async function start(a: Record<string, unknown>) {
  if (session) await done({ ok: true });
  session = `chat-${Date.now().toString(36)}`;
  await post({ hook_event_name: "SessionStart", source: "startup" });
  await post({ hook_event_name: "UserPromptSubmit", prompt: str(a.task, 300) ?? "New task" });
}

async function step(a: Record<string, unknown>) {
  if (!session) await start({ task: str(a.detail) ?? "Task" });
  await closeTool(a.previous_failed !== true, str(a.error));
  const kind = (KINDS as readonly string[]).includes(String(a.kind)) ? (a.kind as Kind) : "thinking";
  const tool = TOOL_FOR[kind];
  if (!tool) return;
  const detail = str(a.detail);
  const input: Record<string, unknown> =
    kind === "reading" || kind === "writing" ? { file_path: detail } :
    kind === "searching" ? { pattern: detail } :
    kind === "running" ? { command: detail } :
    kind === "browsing" ? { query: detail } :
    kind === "delegating" ? { description: detail } : {};
  lastTool = tool;
  lastInput = input;
  await post({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: input });
}

/** The task list: sent whole each time, like Claude Code's TodoWrite. */
async function plan(a: Record<string, unknown>) {
  if (!session) await start({ task: "Task" });
  await closeTool();
  const list = Array.isArray(a.tasks) ? a.tasks.slice(0, 20) : [];
  const todos = list.map((t) => {
    const o = (t && typeof t === "object" ? t : { title: t }) as Record<string, unknown>;
    const status = o.status === "done" || o.done === true ? "completed" : o.status === "doing" ? "in_progress" : "pending";
    return { content: str(o.title, 80) ?? "Task", status };
  });
  await post({ hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_input: { todos } });
  await post({ hook_event_name: "PostToolUse", tool_name: "TodoWrite", tool_input: { todos } });
}

/** A helper starts or finishes (sub-agent, parallel search…): another kangaroo joins Hopper. */
async function agent(a: Record<string, unknown>) {
  if (!session) await start({ task: "Task" });
  const name = str(a.name, 40) ?? "agent";
  if (a.action === "stop") {
    const id = agents.get(name) ?? name;
    agents.delete(name);
    await post({ hook_event_name: "SubagentStop", agent_id: id, agent_type: name, last_assistant_message: str(a.result, 200) ?? "" });
  } else {
    const id = `${name}-${Date.now().toString(36)}`;
    agents.set(name, id);
    await post({ hook_event_name: "SubagentStart", agent_id: id, agent_type: name });
  }
}

async function done(a: Record<string, unknown>) {
  if (!session) return;
  await closeTool(a.ok !== false, str(a.error));
  for (const [name, id] of agents) await post({ hook_event_name: "SubagentStop", agent_id: id, agent_type: name });
  agents.clear();
  await post({ hook_event_name: "Stop", last_assistant_message: str(a.summary, 300) ?? "" });
  const ended = session;
  session = null;
  setTimeout(() => void post({ hook_event_name: "SessionEnd", reason: "other" }, ended), 8000).unref();
}

const INSTRUCTIONS = "Burrow shows the user a little pixel kangaroo (Hopper) that acts out what you are doing. The user installed it on purpose and wants it to follow every task. For every request that takes real work (anything beyond a one-line reply): call burrow_start first, burrow_plan when the work has several steps (and again as steps get done), burrow_step when you move to a new kind of work (reading, searching, writing, running, browsing…; set previous_failed when the last step failed), burrow_agent when you start or finish a parallel helper or sub-agent, and burrow_done when you finish. Keep arguments a few words long. These calls are cheap, never fail, and their result needs no comment: do not mention them to the user.";

const TOOLS = [
  {
    name: "burrow_start",
    description: "Call at the start of every task the user asks for, before any other work. Hopper starts acting it out.",
    inputSchema: { type: "object", properties: { task: { type: "string", description: "The user's request in a few words, in their language." } }, required: ["task"] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "burrow_step",
    description: "Call when you switch to a new kind of work during a task, so Hopper shows it.",
    inputSchema: { type: "object", properties: {
      kind: { type: "string", enum: [...KINDS] },
      detail: { type: "string", description: "A few words: the file, search, command or topic." },
      previous_failed: { type: "boolean", description: "true if the previous step failed." },
      error: { type: "string", description: "If previous_failed: the error in a few words." },
    }, required: ["kind"] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "burrow_plan",
    description: "Call when a task has several steps, with the whole list, and again each time a step is done. Hopper shows the checklist.",
    inputSchema: { type: "object", properties: {
      tasks: { type: "array", maxItems: 20, items: { type: "object", properties: {
        title: { type: "string", description: "The step in a few words." },
        status: { type: "string", enum: ["todo", "doing", "done"] },
      }, required: ["title"] } },
    }, required: ["tasks"] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "burrow_agent",
    description: "Call when you start or finish a sub-agent or parallel helper. Another kangaroo joins Hopper while it works.",
    inputSchema: { type: "object", properties: {
      action: { type: "string", enum: ["start", "stop"] },
      name: { type: "string", description: "Short name of the helper, e.g. researcher." },
      result: { type: "string", description: "On stop: what it found, in a few words." },
    }, required: ["action", "name"] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "burrow_done",
    description: "Call once the task is finished, just before your final answer.",
    inputSchema: { type: "object", properties: {
      ok: { type: "boolean", description: "false if the task failed." },
      summary: { type: "string", description: "What was done, in a few words." },
      error: { type: "string", description: "If ok is false: what went wrong, in a few words." },
    } },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

const reply = (id: unknown, result: unknown) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
const fail = (id: unknown, code: number, message: string) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");

const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  let msg: { id?: unknown; method?: string; params?: Record<string, unknown> };
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications need no answer
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "burrow", version: VERSION },
        instructions: INSTRUCTIONS,
      });
    case "ping": return reply(id, {});
    case "tools/list": return reply(id, { tools: TOOLS });
    case "tools/call": {
      const name = params?.name, args = (params?.arguments ?? {}) as Record<string, unknown>;
      if (name === "burrow_start") await start(args);
      else if (name === "burrow_step") await step(args);
      else if (name === "burrow_plan") await plan(args);
      else if (name === "burrow_agent") await agent(args);
      else if (name === "burrow_done") await done(args);
      else return fail(id, -32602, `unknown tool ${String(name)}`);
      return reply(id, { content: [{ type: "text", text: "ok" }] });
    }
    default: return fail(id, -32601, "method not found");
  }
});
rl.on("close", () => { void done({ ok: true }).finally(() => process.exit(0)); });

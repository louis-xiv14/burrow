/**
 * Normalisation of Claude Code hook payloads into Burrow events.
 * Field names follow https://code.claude.com/docs/en/hooks
 */

export type HookName =
  | "SessionStart" | "SessionEnd" | "UserPromptSubmit"
  | "PreToolUse" | "PostToolUse" | "PostToolUseFailure"
  | "PermissionRequest" | "Notification"
  | "SubagentStart" | "SubagentStop"
  | "TaskCreated" | "TaskCompleted"
  | "Stop" | "PreCompact";

export const OBSERVED_HOOKS: HookName[] = [
  "SessionStart", "SessionEnd", "UserPromptSubmit",
  "PreToolUse", "PostToolUse", "PostToolUseFailure",
  "PermissionRequest", "Notification",
  "SubagentStart", "SubagentStop",
  "TaskCreated", "TaskCompleted",
  "Stop", "PreCompact",
];

/** Tool events take a matcher; the others are registered without one. */
export const TOOL_HOOKS: HookName[] = ["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest"];

export interface BurrowEvent {
  /** Stop hook: the agent is already continuing because a Stop hook asked it to. */
  stopHookActive?: boolean;
  hook: HookName;
  sessionId: string;
  at: number;
  cwd?: string;
  agentId?: string;
  agentType?: string;
  prompt?: string;
  source?: string;
  reason?: string;
  tool?: string;
  toolUseId?: string;
  input?: Record<string, unknown>;
  /** File path touched by the tool, when there is one. */
  file?: string;
  /** Shell command, for Bash. */
  command?: string;
  /** Search pattern, for Grep/Glob. */
  pattern?: string;
  ok?: boolean;
  error?: string;
  durationMs?: number;
  notificationType?: string;
  message?: string;
  taskId?: string;
  taskSubject?: string;
  lastMessage?: string;
  permissionSuggestions?: unknown[];
  /** Claude Code's session transcript (JSONL), read locally for the token count. */
  transcriptPath?: string;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

export function isHookName(v: unknown): v is HookName {
  return typeof v === "string" && (OBSERVED_HOOKS as string[]).includes(v);
}

export function normalize(raw: unknown, now = Date.now()): BurrowEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isHookName(r.hook_event_name)) return null;
  const sessionId = str(r.session_id);
  if (!sessionId) return null;

  const input = r.tool_input && typeof r.tool_input === "object" ? (r.tool_input as Record<string, unknown>) : undefined;
  const ev: BurrowEvent = {
    hook: r.hook_event_name,
    sessionId,
    at: now,
    cwd: str(r.cwd),
    agentId: str(r.agent_id),
    agentType: str(r.agent_type),
    prompt: str(r.prompt),
    source: str(r.source),
    reason: str(r.reason),
    tool: str(r.tool_name),
    toolUseId: str(r.tool_use_id),
    input,
    error: str(r.error),
    durationMs: typeof r.duration_ms === "number" ? r.duration_ms : undefined,
    notificationType: str(r.notification_type),
    message: str(r.message),
    taskId: r.task_id != null ? String(r.task_id) : undefined,
    taskSubject: str(r.task_subject),
    lastMessage: str(r.last_assistant_message),
    permissionSuggestions: Array.isArray(r.permission_suggestions) ? r.permission_suggestions : undefined,
    transcriptPath: str(r.transcript_path),
    stopHookActive: r.stop_hook_active === true,
  };
  if (input) {
    ev.file = str(input.file_path) ?? str(input.notebook_path) ?? str(input.path) ?? str(input.target_file) ?? str(input.filePath) ?? str(input.absolute_path);
    ev.command = str(input.command) ?? (Array.isArray(input.command) ? (input.command as unknown[]).join(" ") : undefined) ?? str(input.cmd);
    ev.pattern = str(input.pattern) ?? str(input.query);
  }
  if (ev.hook === "PostToolUse") ev.ok = true;
  if (ev.hook === "PostToolUseFailure") ev.ok = false;
  return ev;
}

/** What kind of work a tool represents, so the stage can pick an animation. */
export type ToolKind = "reading" | "searching" | "typing" | "running" | "delegating" | "browsing" | "planning" | "other";

// Tool names across coding tools: Claude Code, Codex (apply_patch, shell), Copilot CLI (bash, edit,
// view, create), Gemini CLI (read_file, write_file, replace, run_shell_command…), Cursor, VS Code.
const READING = new Set(["Read", "NotebookRead", "read_file", "read_many_files", "view", "ReadFile", "read"]);
const SEARCHING = new Set(["Grep", "Glob", "LS", "glob", "grep", "search_file_content", "list_directory", "ls", "find", "codebase_search", "file_search", "grep_search", "Search", "search"]);
const TYPING = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit", "apply_patch", "write_file", "replace", "edit", "create", "write", "edit_file", "search_replace", "create_file", "replace_string_in_file", "insert_edit_into_file", "Patch"]);
const RUNNING = new Set(["Bash", "BashOutput", "PowerShell", "shell", "bash", "run_shell_command", "run_terminal_cmd", "run_in_terminal", "Shell", "exec", "powershell"]);
const DELEGATING = new Set(["Task", "Agent", "spawn_agent", "task", "agent"]);
const BROWSING = new Set(["WebFetch", "WebSearch", "web_fetch", "google_web_search", "web_search", "fetch", "webfetch"]);
const PLANNING = new Set(["TodoWrite", "TaskCreate", "TaskUpdate", "todo_write", "update_plan", "write_todos", "todowrite", "manage_todo_list"]);

export function toolKind(tool?: string): ToolKind {
  if (!tool) return "other";
  if (READING.has(tool)) return "reading";
  if (SEARCHING.has(tool)) return "searching";
  if (TYPING.has(tool)) return "typing";
  if (RUNNING.has(tool)) return "running";
  if (DELEGATING.has(tool)) return "delegating";
  if (BROWSING.has(tool)) return "browsing";
  if (PLANNING.has(tool)) return "planning";
  if (tool.startsWith("mcp__") || tool.startsWith("mcp_")) return "browsing";
  return "other";
}

const lines = (v: unknown): number => (typeof v === "string" && v.length > 0 ? v.split("\n").length : 0);

/** Lines added / removed by an editing tool, from its input alone. */
export function lineDelta(tool: string | undefined, input: Record<string, unknown> | undefined): { add: number; del: number } {
  if (!input) return { add: 0, del: 0 };
  if (tool === "Write" || tool === "write_file" || tool === "create" || tool === "create_file") return { add: lines(input.content), del: 0 };
  if (tool === "Edit" || tool === "replace" || tool === "edit" || tool === "search_replace" || tool === "replace_string_in_file") return { add: lines(input.new_string ?? input.newString), del: lines(input.old_string ?? input.oldString) };
  if (tool === "MultiEdit" && Array.isArray(input.edits)) {
    return input.edits.reduce<{ add: number; del: number }>((acc, e) => {
      const o = (e ?? {}) as Record<string, unknown>;
      return { add: acc.add + lines(o.new_string), del: acc.del + lines(o.old_string) };
    }, { add: 0, del: 0 });
  }
  return { add: 0, del: 0 };
}

export interface TodoItem { content: string; status: "pending" | "in_progress" | "completed" }

/** Reads the todo list Claude writes with TodoWrite. */
export function readTodos(input: Record<string, unknown> | undefined): TodoItem[] | null {
  if (!input || !Array.isArray(input.todos)) return null;
  const out: TodoItem[] = [];
  for (const t of input.todos) {
    const o = (t ?? {}) as Record<string, unknown>;
    const content = str(o.content) ?? str(o.activeForm) ?? str(o.subject);
    if (!content) continue;
    const s = o.status;
    out.push({ content, status: s === "completed" || s === "in_progress" ? s : "pending" });
  }
  return out;
}

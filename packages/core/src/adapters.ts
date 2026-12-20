// Adapters: turn the hook events of other AI coding tools into the Claude Code format that
// normalize() reads. Each returns zero, one or several events (a tool that only reports
// "after" gets a start and an end, so Hopper shows the step).
export const SOURCES = ["claude", "codex", "copilot", "cursor", "gemini", "windsurf", "opencode"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<Source, string> = {
  claude: "Claude Code", codex: "Codex", copilot: "Copilot", cursor: "Cursor", gemini: "Gemini", windsurf: "Windsurf", opencode: "OpenCode",
};

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const dirOf = (p?: string) => (p ? p.replace(/[\\/][^\\/]*$/, "") : undefined);

/** Same session id space for every tool, without collisions between them. */
function sid(source: Source, id: unknown): string {
  return `${source}:${str(id) ?? "default"}`;
}

export function adapt(source: Source, raw: Raw): Raw[] {
  switch (source) {
    case "claude": return [raw];
    // Codex and Copilot (PascalCase events) already send Claude Code's names and fields.
    case "codex":
    case "copilot":
    case "opencode": {
      const ev = str(raw.hook_event_name);
      if (!ev) return [];
      return [{ ...raw, session_id: sid(source, raw.session_id) }];
    }
    case "cursor": return cursor(raw);
    case "gemini": return gemini(raw);
    case "windsurf": return windsurf(raw);
  }
}

function pair(base: Raw, tool: string, input: Raw, error?: string): Raw[] {
  return [
    { ...base, hook_event_name: "PreToolUse", tool_name: tool, tool_input: input },
    error !== undefined
      ? { ...base, hook_event_name: "PostToolUseFailure", tool_name: tool, tool_input: input, error }
      : { ...base, hook_event_name: "PostToolUse", tool_name: tool, tool_input: input, tool_response: {} },
  ];
}

function cursor(raw: Raw): Raw[] {
  const roots = Array.isArray(raw.workspace_roots) ? (raw.workspace_roots as unknown[]) : [];
  const base: Raw = { session_id: sid("cursor", raw.conversation_id ?? raw.session_id), cwd: str(raw.cwd) ?? str(roots[0]) };
  switch (raw.hook_event_name) {
    case "sessionStart": return [{ ...base, hook_event_name: "SessionStart", source: "startup" }];
    case "beforeSubmitPrompt": return [{ ...base, hook_event_name: "UserPromptSubmit", prompt: str(raw.prompt) ?? "" }];
    case "postToolUse": return pair(base, str(raw.tool_name) ?? "Tool", obj(raw.tool_input));
    case "postToolUseFailure": return pair(base, str(raw.tool_name) ?? "Tool", obj(raw.tool_input), str(raw.error_message) ?? "failed");
    case "subagentStop": return [{ ...base, hook_event_name: "SubagentStop", agent_id: str(raw.subagent_type) ?? "agent", agent_type: str(raw.subagent_type) ?? "agent" }];
    case "stop": return [{ ...base, hook_event_name: "Stop" }];
    case "sessionEnd": return [{ ...base, hook_event_name: "SessionEnd", reason: str(raw.reason) ?? "other" }];
    default: return [];
  }
}

function gemini(raw: Raw): Raw[] {
  const base: Raw = { session_id: sid("gemini", raw.session_id), cwd: str(raw.cwd) };
  switch (raw.hook_event_name) {
    case "SessionStart": return [{ ...base, hook_event_name: "SessionStart", source: str(raw.source) ?? "startup" }];
    case "BeforeAgent": return [{ ...base, hook_event_name: "UserPromptSubmit", prompt: str(raw.prompt) ?? "" }];
    case "BeforeTool": return [{ ...base, hook_event_name: "PreToolUse", tool_name: raw.tool_name, tool_input: obj(raw.tool_input) }];
    case "AfterTool": {
      const err = str(obj(raw.tool_response).error);
      return [err
        ? { ...base, hook_event_name: "PostToolUseFailure", tool_name: raw.tool_name, tool_input: obj(raw.tool_input), error: err }
        : { ...base, hook_event_name: "PostToolUse", tool_name: raw.tool_name, tool_input: obj(raw.tool_input), tool_response: {} }];
    }
    case "AfterAgent": return [{ ...base, hook_event_name: "Stop" }];
    case "Notification": return raw.notification_type === "ToolPermission"
      ? [{ ...base, hook_event_name: "Notification", notification_type: "permission_prompt", message: str(raw.message) }] : [];
    case "SessionEnd": return [{ ...base, hook_event_name: "SessionEnd", reason: "other" }];
    default: return [];
  }
}

function windsurf(raw: Raw): Raw[] {
  const info = obj(raw.tool_info);
  const file = str(info.file_path);
  const base: Raw = { session_id: sid("windsurf", raw.trajectory_id), cwd: str(info.cwd) ?? dirOf(file) };
  switch (raw.agent_action_name) {
    case "pre_user_prompt": return [{ ...base, hook_event_name: "UserPromptSubmit", prompt: str(info.user_prompt) ?? "" }];
    case "post_read_code": return pair(base, "Read", { file_path: file });
    case "post_write_code": {
      const edits = Array.isArray(info.edits) ? (info.edits as Raw[]) : [];
      return pair(base, "Edit", { file_path: file, old_string: edits.map((e) => str(e.old_string) ?? "").join("\n"), new_string: edits.map((e) => str(e.new_string) ?? "").join("\n") });
    }
    case "post_run_command": return pair(base, "Bash", { command: str(info.command_line) });
    case "post_mcp_tool_use": return pair(base, `mcp__${str(info.mcp_server_name) ?? "server"}__${str(info.mcp_tool_name) ?? "tool"}`, obj(info.mcp_tool_arguments));
    case "post_cascade_response": return [{ ...base, hook_event_name: "Stop" }];
    default: return [];
  }
}

/** Which tool a session comes from, from its id ("codex:abc" → codex). */
export function sourceOf(sessionId: string): Source {
  const p = sessionId.split(":")[0];
  return (SOURCES as readonly string[]).includes(p) ? (p as Source) : "claude";
}

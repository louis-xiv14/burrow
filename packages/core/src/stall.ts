// Stall detector. Hooks only fire when a tool starts and when it ends: there is no heartbeat while
// a tool runs. So "nothing happened for a while" means different things depending on what is
// running: a file read that has said nothing for a minute is probably hung, a test suite or a build
// can be silent for many minutes and be fine. Each kind of work gets its own two thresholds: past
// the first Hopper looks puzzled ("slow"), past the second he worries ("stuck").
import type { StageState } from "./session.js";

export type Stall = "slow" | "stuck" | undefined;

/** Commands that are normally long and quiet: tests, builds, installs, containers, deploys. */
const LONG_COMMAND = /\b(test|tests|jest|vitest|mocha|pytest|tox|rspec|phpunit|cargo|go (test|build)|build|compile|make|cmake|gradle|gradlew|mvn|xcodebuild|swift build|install|npm (ci|i)\b|pnpm|yarn|pip|poetry|uv (sync|pip)|bundle|docker|podman|webpack|vite|tsc|next build|deploy|migrate|terraform|ansible|rsync|scp|wget|curl|sleep|watch|serve|dev)\b/i;

/** [puzzled after, worried after], in seconds, for what the session is doing now. */
export function stallLimits(s: Pick<StageState, "current" | "action"> & { leeway?: number }): [number, number] {
  const [a, b] = baseLimits(s), k = s.leeway ?? 1;
  return [Math.round(a * k), Math.round(b * k)];
}
function baseLimits(s: Pick<StageState, "current" | "action">): [number, number] {
  const tool = s.current.tool ?? "";
  if (!tool) return [180, 480];                                         // the model is thinking between steps
  if (/^(Read|Grep|Glob|LS|NotebookRead|read_file|list_dir|grep_search|file_search|search)$/i.test(tool)) return [60, 180];
  if (/^(WebFetch|WebSearch|web_fetch|web_search)$/i.test(tool)) return [90, 240];
  if (/^(Edit|MultiEdit|Write|NotebookEdit|edit_file|write_file|replace|apply_patch)$/i.test(tool)) return [120, 300];
  if (/^(Task|Agent)$/i.test(tool)) return [600, 1800];                // a sub-agent does its own work
  if (/^(Bash|Shell|run_terminal_cmd|run_shell_command|exec_command)$/i.test(tool)) {
    return LONG_COMMAND.test((s.current.command ?? "").replace(/\/dev\/\w+/g, " ")) ? [600, 1500] : [120, 360];
  }
  return [180, 480];
}

/** Whether a session looks slow or stuck at `now`. Never while it waits for the user or is over. */
export function stallOf(s: StageState, now = Date.now()): Stall {
  if (s.stats.promptAt == null) return undefined;
  if (s.action === "waiting-permission" || s.action === "done" || s.action === "leaving" || s.action === "idle") return undefined;
  const quiet = (now - s.updatedAt) / 1000;
  const [slow, stuck] = stallLimits(s);
  return quiet >= stuck ? "stuck" : quiet >= slow ? "slow" : undefined;
}

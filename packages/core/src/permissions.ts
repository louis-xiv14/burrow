import { randomUUID } from "node:crypto";
import { describe } from "./session.js";
import type { BurrowEvent } from "./events.js";

/**
 * Clickable permissions.
 *
 * Claude Code sends PermissionRequest to Burrow's HTTP hook and waits for the
 * answer. Burrow holds the request until you click Allow or Deny in the app or
 * in Mission Control. If nobody answers in time, or no Burrow window is open,
 * Burrow returns an empty answer and Claude Code shows its own dialog as usual:
 * Burrow never decides on its own.
 */

export type Behavior = "allow" | "deny";

export interface PendingPermission {
  id: string;
  sessionId: string;
  tool: string;
  summary: string;
  command?: string;
  file?: string;
  /** "Always allow" is offered only when Claude Code itself suggested a rule. */
  canRemember: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface Answer { behavior: Behavior; remember?: boolean }

interface Entry { info: PendingPermission; suggestions?: unknown[]; resolve: (a: Answer | null) => void; timer: NodeJS.Timeout }

export class PermissionBroker {
  private pending = new Map<string, Entry>();
  constructor(private onChange: (list: PendingPermission[]) => void = () => {}) {}

  list(): PendingPermission[] {
    return [...this.pending.values()].map((e) => e.info);
  }

  /** Resolves with the user's answer, or null when Claude Code should fall back to its own dialog. */
  request(ev: BurrowEvent, opts: { timeoutMs: number; hasViewers: boolean; enabled: boolean }): Promise<{ answer: Answer | null; suggestions?: unknown[] }> {
    if (!opts.enabled || !opts.hasViewers) return Promise.resolve({ answer: null });
    const id = randomUUID();
    const now = Date.now();
    return new Promise((resolve) => {
      const info: PendingPermission = {
        id,
        sessionId: ev.sessionId,
        tool: ev.tool ?? "?",
        summary: describe(ev),
        command: ev.command,
        file: ev.file,
        canRemember: Array.isArray(ev.permissionSuggestions) && ev.permissionSuggestions.length > 0,
        createdAt: now,
        expiresAt: now + opts.timeoutMs,
      };
      const finish = (a: Answer | null) => {
        const e = this.pending.get(id);
        if (!e) return;
        clearTimeout(e.timer);
        this.pending.delete(id);
        this.onChange(this.list());
        resolve({ answer: a, suggestions: ev.permissionSuggestions });
      };
      const timer = setTimeout(() => finish(null), opts.timeoutMs);
      this.pending.set(id, { info, suggestions: ev.permissionSuggestions, resolve: finish, timer });
      this.onChange(this.list());
    });
  }

  answer(id: string, a: Answer): boolean {
    const e = this.pending.get(id);
    if (!e) return false;
    if (a.behavior !== "allow" && a.behavior !== "deny") return false;
    e.resolve({ behavior: a.behavior, remember: a.remember === true && a.behavior === "allow" && e.info.canRemember });
    return true;
  }

  /** Hands every pending request back to Claude Code, e.g. on shutdown or when the last viewer leaves. */
  releaseAll(): void {
    for (const e of [...this.pending.values()]) e.resolve(null);
  }
}

/** The JSON body Claude Code expects back from a PermissionRequest hook. */
export function permissionResponse(answer: Answer | null, suggestions?: unknown[], message?: string): Record<string, unknown> | null {
  if (!answer) return null;
  if (answer.behavior === "deny") {
    return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: message ?? "The user denied this from Burrow." } } };
  }
  const decision: Record<string, unknown> = { behavior: "allow" };
  if (answer.remember && suggestions && suggestions.length) decision.updatedPermissions = suggestions;
  return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision } };
}

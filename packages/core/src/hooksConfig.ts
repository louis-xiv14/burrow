import { OBSERVED_HOOKS, TOOL_HOOKS, type HookName } from "./events.js";

/**
 * Builds and merges Burrow's HTTP hooks into a Claude Code settings object.
 * Existing hooks are never touched: Burrow only adds or removes its own
 * entries, recognised by their URL.
 */

export interface HttpHook { type: "http"; url: string; timeout: number; headers: Record<string, string> }
interface MatcherGroup { matcher?: string; hooks: Array<Record<string, unknown>> }
type Settings = Record<string, unknown> & { hooks?: Record<string, MatcherGroup[]> };

export const TOKEN_HEADER = "X-Burrow-Token";

export function hookUrl(port: number): string {
  return `http://127.0.0.1:${port}/hook`;
}

export function isBurrowHook(h: unknown): boolean {
  if (!h || typeof h !== "object") return false;
  const o = h as Record<string, unknown>;
  return o.type === "http" && typeof o.url === "string" && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/hook$/.test(o.url);
}

export function burrowHooks(port: number, token: string, permissionTimeoutSec: number): Record<HookName, MatcherGroup[]> {
  const out = {} as Record<HookName, MatcherGroup[]>;
  for (const name of OBSERVED_HOOKS) {
    // Observation hooks answer in milliseconds; the permission hook waits for your click.
    const timeout = name === "PermissionRequest" ? permissionTimeoutSec + 5 : 5;
    const hook: HttpHook = { type: "http", url: hookUrl(port), timeout, headers: { [TOKEN_HEADER]: token } };
    const group: MatcherGroup = TOOL_HOOKS.includes(name) ? { matcher: "*", hooks: [hook as never] } : { hooks: [hook as never] };
    out[name] = [group];
  }
  return out;
}

/** Removes every Burrow hook, dropping groups and events left empty. Returns a new object. */
export function removeBurrowHooks(settings: Settings): Settings {
  const copy: Settings = structuredClone(settings ?? {});
  if (!copy.hooks || typeof copy.hooks !== "object") return copy;
  for (const [event, groups] of Object.entries(copy.hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = groups
      .map((g) => ({ ...g, hooks: Array.isArray(g.hooks) ? g.hooks.filter((h) => !isBurrowHook(h)) : g.hooks }))
      .filter((g) => !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (kept.length) copy.hooks[event] = kept; else delete copy.hooks[event];
  }
  if (Object.keys(copy.hooks).length === 0) delete copy.hooks;
  return copy;
}

/** Adds Burrow's hooks after removing any older Burrow entries, so running it twice changes nothing. */
export function mergeBurrowHooks(settings: Settings, port: number, token: string, permissionTimeoutSec: number): Settings {
  const clean = removeBurrowHooks(settings);
  const hooks = (clean.hooks ??= {});
  for (const [event, groups] of Object.entries(burrowHooks(port, token, permissionTimeoutSec))) {
    hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...groups];
  }
  return clean;
}

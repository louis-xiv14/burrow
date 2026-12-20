import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { mergeBurrowHooks, removeBurrowHooks, isBurrowHook, type BurrowConfig } from "@burrow/core";

export function claudeSettingsPath(): string {
  return process.env.BURROW_CLAUDE_SETTINGS || join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json");
}

function readSettings(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
  const text = readFileSync(path, "utf8");
  if (text.trim() === "") return {};
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
    return v;
  } catch {
    throw new Error(`${path} n'est pas un JSON valide : Burrow ne le modifie pas. Corrige-le puis relance l'installation.`);
  }
}

/** Writes atomically (temp file + rename), keeping the original file mode. */
function writeSettings(path: string, data: Record<string, unknown>) {
  mkdirSync(dirname(path), { recursive: true });
  const mode = existsSync(path) ? statSync(path).mode & 0o777 : 0o600;
  const tmp = `${path}.burrow-tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode });
  renameSync(tmp, path);
}

/** Backs up settings.json (once as .bak, plus a timestamped copy) and adds Burrow's hooks. */
export function installHooks(cfg: BurrowConfig, path = claudeSettingsPath()): { backup: string | null; events: number } {
  const current = readSettings(path);
  const merged = mergeBurrowHooks(current, cfg.port, cfg.token, cfg.permissions.timeoutSec);
  // Nothing to change (a reinstall or an update): no write, no new backup file.
  if (existsSync(path) && JSON.stringify(merged) === JSON.stringify(current)) return { backup: null, events: countBurrowHooks(merged) };
  let backup: string | null = null;
  if (existsSync(path)) {
    backup = `${path}.bak-burrow-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    copyFileSync(path, backup);
    if (!existsSync(`${path}.bak`)) copyFileSync(path, `${path}.bak`);
  }
  writeSettings(path, merged);
  return { backup, events: countBurrowHooks(merged) };
}

export function uninstallHooks(path = claudeSettingsPath()): number {
  if (!existsSync(path)) return 0;
  const current = readSettings(path);
  const before = countBurrowHooks(current);
  if (before > 0) writeSettings(path, removeBurrowHooks(current));
  return before;
}

export function countBurrowHooks(settings: Record<string, unknown>): number {
  const hooks = settings.hooks as Record<string, Array<{ hooks?: unknown[] }>> | undefined;
  if (!hooks) return 0;
  let n = 0;
  for (const groups of Object.values(hooks)) for (const g of groups ?? []) for (const h of g.hooks ?? []) if (isBurrowHook(h)) n++;
  return n;
}

export function installedHookCount(path = claudeSettingsPath()): number {
  try { return countBurrowHooks(readSettings(path)); } catch { return -1; }
}

// ---------- Claude Desktop connector ----------
/** claude_desktop_config.json, where Claude Desktop lists the local connectors (MCP servers). */
export function desktopConfigPath(): string {
  if (process.env.BURROW_DESKTOP_CONFIG) return process.env.BURROW_DESKTOP_CONFIG;
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  return join(homedir(), ".config", "Claude", "claude_desktop_config.json");
}

function readJsonFile(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return {};
  try {
    const v = JSON.parse(readFileSync(path, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

function writeJsonAtomic(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.burrow-tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, path);
}

/** Adds the Burrow connector to Claude Desktop. Other connectors and settings are kept. */
export function installDesktopConnector(node: string, mcpJs: string, home: string, path = desktopConfigPath()): "added" | "skipped" {
  const cfg = readJsonFile(path);
  if (cfg === null) return "skipped"; // unreadable: never rewrite a file we don't understand
  const servers = (cfg.mcpServers && typeof cfg.mcpServers === "object" ? cfg.mcpServers : {}) as Record<string, unknown>;
  const entry = { command: node, args: [mcpJs], env: { BURROW_HOME: home } };
  if (JSON.stringify(servers.burrow) === JSON.stringify(entry)) return "added";
  // Keep the very first backup: it is the file as it was before Burrow ever touched it.
  if (existsSync(path) && !existsSync(`${path}.bak-burrow`)) copyFileSync(path, `${path}.bak-burrow`);
  servers.burrow = entry;
  cfg.mcpServers = servers;
  writeJsonAtomic(path, cfg);
  return "added";
}

export function uninstallDesktopConnector(path = desktopConfigPath()): boolean {
  const cfg = readJsonFile(path);
  if (!cfg || !cfg.mcpServers || typeof cfg.mcpServers !== "object") return false;
  const servers = cfg.mcpServers as Record<string, unknown>;
  if (!("burrow" in servers)) return false;
  delete servers.burrow;
  writeJsonAtomic(path, cfg);
  return true;
}

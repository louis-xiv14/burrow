import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaults } from "@burrow/core";
import { installHooks, uninstallHooks, installedHookCount } from "../settings.js";

const original = {
  extraKnownMarketplaces: { paper: { source: { source: "git", url: "https://github.com/paper-design/agent-plugins.git" } } },
  theme: "auto",
  hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "rtk hook claude" }] }] },
};

test("installation puis désinstallation sur un vrai fichier settings.json", () => {
  const dir = mkdtempSync(join(tmpdir(), "claude-"));
  const path = join(dir, "settings.json");
  writeFileSync(path, JSON.stringify(original, null, 2));
  const cfg = defaults();

  const r = installHooks(cfg, path);
  assert.equal(r.events, 14);
  assert.ok(r.backup && readdirSync(dir).some((f) => f.startsWith("settings.json.bak")));
  const after = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(after.hooks.PreToolUse[0].hooks[0].command, "rtk hook claude", "le hook rtk existant est conservé");
  assert.equal(after.theme, "auto");
  assert.equal(installedHookCount(path), 14);

  installHooks(cfg, path);
  assert.equal(installedHookCount(path), 14, "réinstaller ne duplique pas");

  assert.equal(uninstallHooks(path), 14);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), original);
});

test("un settings.json invalide n'est jamais réécrit", () => {
  const dir = mkdtempSync(join(tmpdir(), "claude-"));
  const path = join(dir, "settings.json");
  writeFileSync(path, "{ cassé");
  assert.throws(() => installHooks(defaults(), path), /pas un JSON valide/);
  assert.equal(readFileSync(path, "utf8"), "{ cassé");
});

test("pas de settings.json : il est créé", () => {
  const dir = mkdtempSync(join(tmpdir(), "claude-"));
  const path = join(dir, "sub", "settings.json");
  assert.equal(installHooks(defaults(), path).backup, null);
  assert.equal(installedHookCount(path), 14);
});

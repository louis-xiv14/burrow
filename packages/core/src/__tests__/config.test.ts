import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, sanitize } from "../config.js";

test("premier lancement : config créée avec un jeton privé", () => {
  const home = mkdtempSync(join(tmpdir(), "burrow-"));
  const cfg = loadConfig(home);
  assert.match(cfg.token, /^[a-f0-9]{48}$/);
  const onDisk = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
  assert.equal(onDisk.token, cfg.token);
  if (process.platform !== "win32") assert.equal(statSync(join(home, "config.json")).mode & 0o777, 0o600);
  assert.equal(loadConfig(home).token, cfg.token, "le jeton reste le même aux lancements suivants");
});

test("les valeurs invalides sont remplacées par les valeurs par défaut", () => {
  const c = sanitize({ port: 80, token: "short", display: { toolsForMission: -2 }, chatCards: "everything", permissions: { timeoutSec: 9999 } });
  assert.equal(c.port, 47823);
  assert.notEqual(c.token, "short");
  assert.equal(c.display.toolsForMission, 4);
  assert.equal(c.chatCards, "summary");
  assert.equal(c.permissions.timeoutSec, 25);
});

test("un fichier corrompu ne casse pas le démarrage", () => {
  const home = mkdtempSync(join(tmpdir(), "burrow-"));
  writeFileSync(join(home, "config.json"), "{oops");
  assert.ok(loadConfig(home).token.length >= 32);
});

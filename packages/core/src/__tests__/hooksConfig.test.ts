import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeBurrowHooks, removeBurrowHooks } from "../hooksConfig.js";

const existing = {
  model: "opus",
  hooks: {
    PostToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "/usr/local/bin/lint.sh" }] }],
  },
};

test("la fusion garde les hooks existants et ajoute ceux de Burrow", () => {
  const merged = mergeBurrowHooks(existing, 47823, "a".repeat(48), 25);
  assert.equal(merged.model, "opus");
  const post = (merged.hooks as any).PostToolUse;
  assert.equal(post.length, 2);
  assert.equal(post[0].hooks[0].command, "/usr/local/bin/lint.sh");
  assert.equal(post[1].hooks[0].url, "http://127.0.0.1:47823/hook");
  assert.equal((merged.hooks as any).PermissionRequest[0].hooks[0].timeout, 30);
  assert.equal((merged.hooks as any).SessionStart[0].matcher, undefined);
});

test("fusionner deux fois ne duplique rien", () => {
  const once = mergeBurrowHooks(existing, 47823, "a".repeat(48), 25);
  const twice = mergeBurrowHooks(once, 47823, "a".repeat(48), 25);
  assert.deepEqual(twice, once);
});

test("la désinstallation rend exactement le fichier d'origine", () => {
  const merged = mergeBurrowHooks(existing, 47823, "a".repeat(48), 25);
  assert.deepEqual(removeBurrowHooks(merged), existing);
  assert.deepEqual(removeBurrowHooks(mergeBurrowHooks({}, 47823, "a".repeat(48), 25)), {});
});

test("l'original n'est jamais modifié en place", () => {
  const snapshot = JSON.stringify(existing);
  mergeBurrowHooks(existing, 47823, "a".repeat(48), 25);
  assert.equal(JSON.stringify(existing), snapshot);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { stallLimits, stallOf } from "../stall.js";
import type { StageState } from "../session.js";

const base = (over: Partial<StageState> = {}): StageState => ({
  sessionId: "s", project: "p", cwd: null, prompt: "go", theme: "general" as never, subject: null, tier: 1, action: "reading",
  current: { tool: "Read", file: "a.ts" }, lastResult: null, tasks: [], agents: [], stuck: null, celebrate: "none", log: [],
  stats: { tools: 1, ok: 0, fail: 0, filesRead: 0, filesEdited: 0, add: 0, del: 0, startedAt: 0, promptAt: 0 },
  updatedAt: 0, ...over,
} as StageState);

test("a file read that says nothing for a minute looks slow, then stuck", () => {
  const s = base();
  assert.equal(stallOf(s, 30_000), undefined);
  assert.equal(stallOf(s, 61_000), "slow");
  assert.equal(stallOf(s, 181_000), "stuck");
});

test("a test suite or a build may stay quiet much longer", () => {
  const s = base({ action: "running" as never, current: { tool: "Bash", command: "npm test -- --runInBand" } });
  assert.equal(stallOf(s, 300_000), undefined);
  assert.equal(stallOf(s, 650_000), "slow");
  assert.deepEqual(stallLimits({ current: { tool: "Bash", command: "ls -la" }, action: "running" as never }), [120, 360]);
});

test("never while waiting for the user, nor when no task is open", () => {
  assert.equal(stallOf(base({ action: "waiting-permission" }), 10_000_000), undefined);
  assert.equal(stallOf(base({ stats: { ...base().stats, promptAt: null } }), 10_000_000), undefined);
  assert.equal(stallOf(base({ action: "done" }), 10_000_000), undefined);
});

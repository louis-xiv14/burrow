import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify, loops, offTopic, receipt, skillFor, repeated, type Step } from "../insights.js";
import { decide, effective } from "../rules.js";
import { Coach, teamRules } from "../coach.js";

const st = (at: number, tool: string, x: Partial<Step> = {}): Step => ({ at, tool, ...x });

test("done is proven only when tests ran after the last change and passed", () => {
  assert.equal(verify([st(1, "Edit", { file: "a.ts", ok: true }), st(2, "Bash", { command: "npm test", ok: true })]).status, "proved");
  assert.equal(verify([st(1, "Bash", { command: "npm test", ok: true }), st(2, "Edit", { file: "a.ts", ok: true })]).status, "unverified");
  assert.equal(verify([st(1, "Edit", { file: "a.ts", ok: true }), st(2, "Bash", { command: "npm test", ok: false })]).status, "failed");
  assert.equal(verify([st(1, "Read", { file: "a.ts", ok: true })]).status, "none");
  const ext = verify([st(1, "Edit", { file: "a.ts", ok: true })], undefined, [{ at: 2, source: "ci", text: "green", ok: true }]);
  assert.equal(ext.status, "proved", "evidence from another tool counts");
});

test("fake 'done' is flagged", () => {
  const v = verify([st(1, "Edit", { file: "a.ts", ok: true })], "Done! All tests pass.");
  assert.match(v.warnings[0], /no test was run/);
  const bent = verify([st(1, "Bash", { command: "npm test", ok: false }), st(2, "Edit", { file: "src/a.test.ts", ok: true }), st(3, "Bash", { command: "npm test", ok: true })]);
  assert.match(bent.warnings[0], /test files after a failure/);
});

test("loops and off-topic changes", () => {
  const fail = (i: number) => st(i, "Bash", { command: "npm run build", ok: false, error: "TS2322 at line " + i });
  assert.match(loops([fail(1), fail(2), fail(3)]) ?? "", /same error 3 times/);
  assert.equal(loops([fail(1), st(2, "Edit", { file: "a.ts", ok: true })]), undefined);
  assert.match(offTopic([st(1, "Edit", { file: "/p/package-lock.json", ok: true })], "add a dark mode button") ?? "", /lockfile/);
  assert.equal(offTopic([st(1, "Edit", { file: "/p/package-lock.json", ok: true })], "upgrade react"), undefined);
});

test("receipt carries a badge, files and commands", () => {
  const steps = [st(1, "Edit", { file: "/p/a.ts", ok: true }), st(2, "Bash", { command: "npm test", ok: true, auto: true })];
  const r = receipt({ project: "shop", prompt: "fix it", steps, verdict: verify(steps), ms: 120000 });
  assert.match(r, /Burrow-verified%20%E2%9C%93%20tests%20passed-brightgreen/); assert.match(r, /`a.ts`/); assert.match(r, /auto-approved/);
});

test("skills and repeated requests", () => {
  assert.equal(skillFor(["make a pdf", "pdf report", "export pdf"], new Set()), "pdf");
  assert.equal(skillFor(["make a pdf", "pdf report", "export pdf"], new Set(["pdf"])), undefined);
  assert.equal(repeated(Array(4).fill("write the weekly changelog for the repo")), "write the weekly");
});

test("profiles, project rules and team rules", () => {
  const rules = { allow: ["Bash(npm test*)"], deny: [], projects: { "/w/client": { allow: [], deny: ["Bash(npm test*)"] } } };
  assert.equal(decide(effective({ ...rules, profile: "careful" }, "/w/me"), { tool: "Bash", command: "npm test", cwd: "/w/me" }).behavior, "ask");
  assert.equal(decide(effective(rules, "/w/client/app"), { tool: "Bash", command: "npm test", cwd: "/w/client/app" }).behavior, "deny");
  assert.equal(decide(effective({ allow: [], deny: [], profile: "trust" }, "/w/me"), { tool: "Edit", file: "/w/me/src/a.ts", cwd: "/w/me" }).behavior, "allow");
  assert.equal(decide(effective({ allow: [], deny: [], profile: "trust" }, "/w/me"), { tool: "Bash", command: "rm -rf ~", cwd: "/w/me" }).behavior, "ask");
  const dir = mkdtempSync(join(tmpdir(), "team-")); mkdirSync(join(dir, ".burrow"));
  writeFileSync(join(dir, ".burrow", "rules.json"), JSON.stringify({ allow: ["Bash(make*)"], deny: ["Bash(git push*)"] }));
  const team = teamRules(dir)!;
  const base = { allow: [], deny: [] };
  assert.equal(decide(effective(base, dir, team), { tool: "Bash", command: "make", cwd: dir }).behavior, "ask", "team allow needs your OK");
  assert.equal(decide(effective(base, dir, team), { tool: "Bash", command: "git push", cwd: dir }).behavior, "deny", "team deny always applies");
  assert.equal(decide(effective({ ...base, trustedTeams: [team.hash] }, dir, team), { tool: "Bash", command: "make", cwd: dir }).behavior, "allow");
});

test("welcome back summary and stall journal", () => {
  const home = mkdtempSync(join(tmpdir(), "coach-"));
  const c = new Coach(home);
  c.lastUserAt = Date.now() - 30 * 60000;
  c.bump("autoAllowed"); c.bump("autoAllowed"); c.bump("autofixed");
  assert.match(c.userSeen() ?? "", /2 approved by your rules · 1 hung command unstuck/);
  assert.equal(c.userSeen(), null, "only once");
  const s = { sessionId: "x", updatedAt: Date.now() - 200000, current: { tool: "Bash" } } as never;
  c.stallChange(s, "slow", 120); c.stallEnd("x", "resumed");
  assert.deepEqual(c.stallReport()[0], { tool: "Bash", stalls: 1, falseAlarmRate: 1 });
  assert.equal(c.week().autoAllowed, 2);
});

test("shell edits count as changes; a test chained after them proves them", () => {
  const v = verify([{ at: 1, tool: "Bash", command: "sed -i 's/a/b/' src/x.ts && npm test", ok: true }]);
  assert.equal(v.status, "proved");
  const w = verify([{ at: 1, tool: "Bash", command: "npm test", ok: true }, { at: 2, tool: "Bash", command: "echo 1 > src/x.ts", ok: true }]);
  assert.equal(w.status, "unverified");
  assert.equal(verify([], undefined, [], [], { changedFiles: 2 }).status, "unverified", "changes seen only in the diff");
});

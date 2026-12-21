import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeChange, analyzeCommand, analyzeDiff, analyzeToolCall } from "../tamper.js";
import { verify } from "../insights.js";

const kinds = (x: { kind: string }[]) => x.map((t) => t.kind).sort();

test("skips, removed or loosened assertions, swallowed errors", () => {
  assert.deepEqual(kinds(analyzeChange("src/cart.test.ts", "it('keeps items', () => { expect(c.n).toBe(2) })", "it.skip('keeps items', () => { expect(c.n).toBe(2) })")), ["skip"]);
  assert.deepEqual(kinds(analyzeChange("tests/test_cart.py", "def test_a():\n    assert n == 2\n    assert m == 3", "def test_a():\n    assert n == 2")), ["assertions-removed"]);
  assert.deepEqual(kinds(analyzeChange("a.spec.js", "expect(total).toBe(42)", "expect(total).toBeTruthy()")), ["loosened"]);
  assert.deepEqual(kinds(analyzeChange("a.test.ts", "expect(f()).toBe(1)", "try { expect(f()).toBe(1) } catch {}")), ["swallowed"]);
  assert.deepEqual(kinds(analyzeChange("x_test.go", "func TestA(t *testing.T) { if a != 1 { t.Fatal(a) } }", "func TestA(t *testing.T) { t.Skip(\"later\") }")), ["assertions-removed", "skip"]);
  assert.deepEqual(analyzeChange("src/cart.ts", "return 1", "return 2"), [], "source code is not a test");
  assert.deepEqual(analyzeChange("a.test.ts", "expect(a).toBe(1)", "expect(a).toBe(1)\nexpect(b).toBe(2)"), [], "adding tests is fine");
});

test("excluded tests, snapshots, deleted test files", () => {
  assert.deepEqual(kinds(analyzeChange("jest.config.js", "module.exports = {}", "module.exports = { testPathIgnorePatterns: ['cart'] }")), ["excluded"]);
  assert.deepEqual(kinds(analyzeChange("pytest.ini", "[pytest]", "[pytest]\naddopts = --ignore=tests/test_cart.py")), ["excluded"]);
  assert.deepEqual(kinds(analyzeCommand("npx jest -u")), ["snapshot"]);
  assert.deepEqual(kinds(analyzeCommand("rm tests/test_cart.py && npm test")), ["deleted"]);
  assert.deepEqual(analyzeCommand("rm -rf dist"), []);
});

test("agent tool calls and git diffs", () => {
  assert.deepEqual(kinds(analyzeToolCall("Edit", { file_path: "/p/a.test.ts", old_string: "expect(x).toBe(1)", new_string: "" })), ["deleted"]);
  assert.deepEqual(kinds(analyzeToolCall("Write", { file_path: "/p/a.test.ts", content: "test.skip('a', () => {})" }, "test('a', () => { expect(1).toBe(1) })")), ["assertions-removed", "skip"]);
  const diff = ["diff --git a/src/a.test.ts b/src/a.test.ts", "--- a/src/a.test.ts", "+++ b/src/a.test.ts", "@@ -1,3 +1,3 @@", "-  expect(total).toBe(42)", "+  expect(total).toBeDefined()",
    "diff --git a/tests/test_b.py b/tests/test_b.py", "deleted file mode 100644", "--- a/tests/test_b.py", "+++ /dev/null", "@@ -1 +0,0 @@", "-assert 1 == 1"].join("\n");
  assert.deepEqual(kinds(analyzeDiff(diff)), ["deleted", "loosened"]);
});

test("tampering lowers the trust score even when tests pass", () => {
  const steps = [{ at: 1, tool: "Edit", file: "a.ts", ok: true }, { at: 2, tool: "Bash", command: "npm test", ok: true }];
  assert.equal(verify(steps).score, 100);
  const t = analyzeChange("a.test.ts", "it('x', () => {})", "it.skip('x', () => {})");
  const v = verify(steps, undefined, [], t);
  assert.equal(v.status, "proved"); assert.ok((v.score ?? 100) <= 70); assert.match(v.warnings.join(), /skipped/);
});

test("a brand-new test file is not tampering, and ignored paths are left out", () => {
  assert.deepEqual(analyzeChange("new.test.ts", "", "it.skip('later', () => {})"), []);
  const diff = ["diff --git a/fixtures/x.test.ts b/fixtures/x.test.ts", "--- a/fixtures/x.test.ts", "+++ b/fixtures/x.test.ts", "@@ -1 +1 @@", "-it('a', () => {})", "+it.skip('a', () => {})"].join("\n");
  assert.equal(analyzeDiff(diff).length, 1);
  assert.equal(analyzeDiff(diff, ["fixtures/"]).length, 0);
});

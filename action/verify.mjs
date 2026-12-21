// Burrow Verify (GitHub Action): reads the pull request's diff and flags test tampering.
// No dependencies, no network, nothing leaves the runner. Same detector as Burrow on your desktop.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { analyzeDiff } from "./tamper.mjs";

const base = process.env.BURROW_BASE || "origin/main";
const fail = (process.env.BURROW_FAIL ?? "true") !== "false";
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 512_000_000 });

let diff;
try { diff = git("diff", "--no-color", "-M", `${base}...HEAD`); }
catch {
  try { git("fetch", "--no-tags", "--depth=200", "origin", base); diff = git("diff", "--no-color", "-M", `${base}...HEAD`); }
  catch (e) { console.log(`::error::Burrow Verify could not diff against ${base}. Use actions/checkout with fetch-depth: 0.`); process.exit(1); }
}

const ignore = (process.env.BURROW_IGNORE ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const found = analyzeDiff(diff, ignore);
const esc = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
for (const t of found) console.log(`::warning file=${esc(t.file)},title=Test tampering (${t.kind})::${esc(t.detail)}`);

const lines = found.length
  ? ["## 🦘 Burrow Verify: test changes to check", "", `${found.length} change(s) could make tests pass without fixing the code. Each needs a reason in the PR.`, "", "| Kind | File | What changed |", "|---|---|---|", ...found.map((t) => `| ${t.kind} | \`${t.file}\` | ${t.detail.replace(/\|/g, "\\|")} |`)]
  : ["## 🦘 Burrow Verify", "", "✓ No skipped, deleted, loosened or excluded tests in this pull request."];
lines.push("", "_[Burrow](https://github.com/louis-xiv14/burrow): proof and safety for coding agents._");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `findings=${found.length}\n`);
console.log(found.length ? `✗ ${found.length} test change(s) to check.` : "✓ No test tampering found.");
process.exit(found.length && fail ? 1 : 0);

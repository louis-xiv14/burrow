// Hopper's judgement: what really happened during a task, from the agent's own hooks.
// Zero tokens: everything here is computed from events Burrow already receives.
//  - verify():   is "done" proven (tests run after the last edit, and passing) or only announced?
//  - loops():    the agent going round in circles (same error, same file over and over)
//  - offTopic(): sensitive files changed that your request never mentioned
//  - receipt():  a short, checkable summary to paste in a pull request
import { basename } from "node:path";

export interface Step { at: number; tool: string; command?: string; file?: string; ok?: boolean; error?: string; auto?: boolean }
export interface Evidence { at: number; source: string; text: string; ok: boolean }
export interface Verdict {
  status: "proved" | "unverified" | "failed" | "none";
  edits: number; tests: number; testsOk: boolean | null;
  warnings: string[];
}

const TEST = /\b(test|tests|jest|vitest|pytest|mocha|playwright test|cargo test|go test|rspec|phpunit|npm t\b|tsc\b|typecheck|lint|eslint|ruff|mypy|cargo check|build)\b/i;
const EDIT = /^(edit|write|multiedit|notebookedit|apply_patch|edit_file|write_file|replace)$/i;
const isTestFile = (f = "") => /(^|\/)(__tests__|tests?|spec)(\/|$)|\.(test|spec)\.[jt]sx?$|_test\.(go|py)$|test_[^/]*\.py$/.test(f);
const CLAIM = /\b(all (the )?tests (now )?pass|tests (are )?passing|tests pass|everything (works|passes)|build (now )?(passes|succeeds)|verified|fully working|tous les tests passent|les tests passent)\b/i;

export function verify(steps: Step[], finalText?: string, evidence: Evidence[] = []): Verdict {
  const warnings: string[] = [];
  const edits = steps.filter((s) => EDIT.test(s.tool));
  const lastEdit = edits.length ? edits[edits.length - 1].at : 0;
  const tests = steps.filter((s) => s.command && TEST.test(s.command) && s.ok !== undefined);
  const after = tests.filter((s) => s.at >= lastEdit);
  const lastTest = after[after.length - 1];
  const extra = evidence.filter((e) => e.at >= lastEdit);
  let status: Verdict["status"] = "none";
  if (edits.length) {
    if (lastTest || extra.length) status = (lastTest ? lastTest.ok : true) && extra.every((e) => e.ok) ? "proved" : "failed";
    else status = "unverified";
  }
  // "done" claims that nothing backs up
  if (finalText && CLAIM.test(finalText)) {
    if (!tests.length) warnings.push("claims tests pass, but no test was run");
    else if (edits.length && !after.length) warnings.push("claims tests pass, but code changed after the last test run");
    else if (lastTest && !lastTest.ok) warnings.push("claims tests pass, but the last test run failed");
  }
  // a failing test followed by edits to test files, then a pass: the test may have been bent to pass
  const firstFail = tests.findIndex((t) => t.ok === false);
  if (firstFail >= 0) {
    const failAt = tests[firstFail].at;
    const testEdits = edits.filter((e) => e.at > failAt && isTestFile(e.file));
    if (testEdits.length && lastTest?.ok) warnings.push(`changed test files after a failure (${[...new Set(testEdits.map((e) => basename(e.file ?? "")))].slice(0, 3).join(", ")}): check the test was not weakened`);
  }
  return { status, edits: edits.length, tests: tests.length, testsOk: lastTest ? !!lastTest.ok : null, warnings };
}

/** The agent going round in circles. */
export function loops(steps: Step[]): string | undefined {
  const recent = steps.slice(-30);
  const errs = new Map<string, number>();
  for (const s of recent) if (s.ok === false) {
    const k = `${s.tool}:${(s.error ?? s.command ?? "").replace(/\d+/g, "#").slice(0, 80)}`;
    errs.set(k, (errs.get(k) ?? 0) + 1);
    if ((errs.get(k) ?? 0) >= 3) return `same error 3 times (${s.tool}${s.command ? ": " + s.command.slice(0, 40) : ""})`;
  }
  const files = new Map<string, number>();
  for (const s of recent) if (EDIT.test(s.tool) && s.file) {
    files.set(s.file, (files.get(s.file) ?? 0) + 1);
    if ((files.get(s.file) ?? 0) >= 6) return `edited ${basename(s.file)} 6 times`;
  }
  const cmds = new Map<string, number>();
  for (const s of recent) if (s.command && s.ok === false) {
    cmds.set(s.command, (cmds.get(s.command) ?? 0) + 1);
    if ((cmds.get(s.command) ?? 0) >= 3) return `ran the same failing command 3 times`;
  }
  return undefined;
}

const SENSITIVE: [RegExp, string, RegExp][] = [
  [/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum)$/, "lockfile", /lock|depend|install|upgrade|version|package/i],
  [/(^|\/)(migrations?|db\/migrate)\//, "database migration", /migrat|database|schema|db\b|table|column/i],
  [/(^|\/)\.github\/|(^|\/)\.gitlab-ci|Jenkinsfile|(^|\/)\.circleci\//, "CI config", /ci\b|pipeline|workflow|github action|deploy/i],
  [/(^|\/)(Dockerfile|docker-compose[^/]*|k8s\/|terraform\/|[^/]*\.tf)$/, "infrastructure", /docker|deploy|infra|terraform|k8s|kubernetes|container/i],
  [/(^|\/)\.env(\.|$)/, "environment file", /env|secret|config|key/i],
];
/** Sensitive files changed though your request never mentioned them. */
export function offTopic(steps: Step[], prompt: string | null): string | undefined {
  const p = prompt ?? "";
  for (const s of steps) if (EDIT.test(s.tool) && s.file) {
    for (const [re, label, words] of SENSITIVE) if (re.test(s.file) && !words.test(p) && !p.includes(basename(s.file))) return `changed a ${label} (${basename(s.file)}) you didn't ask about`;
  }
  return undefined;
}

/** A short, checkable summary of the task, to paste in a pull request. */
export function receipt(o: { project: string; prompt: string | null; steps: Step[]; verdict: Verdict; ms: number; tokens?: number; evidence?: Evidence[] }): string {
  const files = [...new Set(o.steps.filter((s) => EDIT.test(s.tool) && s.file).map((s) => s.file as string))];
  const cmds = o.steps.filter((s) => s.command).map((s) => `${s.ok === false ? "✗" : "✓"} \`${s.command!.slice(0, 90)}\`${s.auto ? " (auto-approved by rule)" : ""}`);
  // shields.io static badge: label-message-color (spaces as %20, no bare dashes in the message)
  const badge = o.verdict.status === "proved" ? "verified%20%E2%9C%93%20tests%20passed-brightgreen" : o.verdict.status === "failed" ? "tests%20failing-red" : o.verdict.status === "unverified" ? "not%20verified-orange" : "no%20code%20changes-lightgrey";
  const lines = [
    `![Burrow](https://img.shields.io/badge/Burrow-${badge})`,
    "",
    `**Task:** ${(o.prompt ?? "").replace(/\s+/g, " ").slice(0, 200) || "(no prompt)"}`,
    `**Project:** ${o.project} · ${Math.max(1, Math.round(o.ms / 60000))} min${o.tokens ? ` · ${Math.round(o.tokens / 1000)}k tokens` : ""}`,
    "",
    `**Files changed (${files.length}):** ${files.slice(0, 20).map((f) => `\`${basename(f)}\``).join(", ") || "none"}`,
    "",
    "**Commands:**",
    ...(cmds.length ? cmds.slice(-15).map((c) => `- ${c}`) : ["- none"]),
    ...(o.evidence?.length ? ["", "**Evidence:**", ...o.evidence.map((e) => `- ${e.ok ? "✓" : "✗"} ${e.source}: ${e.text}`)] : []),
    ...(o.verdict.warnings.length ? ["", "**Warnings:**", ...o.verdict.warnings.map((w) => `- ⚠ ${w}`)] : []),
    "",
    "_Receipt written by [Burrow](https://github.com/louis-xiv14/burrow) from the agent's hooks._",
  ];
  return lines.join("\n");
}

/** Skills worth suggesting from what you ask for (only ones you don't have). */
const SKILLS: [RegExp, string][] = [
  [/\bpdf\b/i, "pdf"], [/\b(docx|word document|word file)\b/i, "docx"], [/\b(xlsx|excel|spreadsheet)\b/i, "xlsx"], [/\b(pptx|powerpoint|slides?|deck)\b/i, "pptx"],
  [/\b(landing page|ui|design|css|tailwind|front-?end)\b/i, "frontend-design"], [/\b(e2e|playwright|browser test)\b/i, "webapp-testing"], [/\bmcp server\b/i, "mcp-builder"],
];
export function skillFor(prompts: string[], installed: Set<string>): string | undefined {
  for (const [re, skill] of SKILLS) if (!installed.has(skill) && prompts.filter((p) => re.test(p)).length >= 3) return skill;
  return undefined;
}
/** The same kind of request again and again: worth turning into a skill. */
export function repeated(prompts: string[]): string | undefined {
  const heads = new Map<string, number>();
  for (const p of prompts) {
    const h = p.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean).slice(0, 3).join(" ");
    if (h.split(" ").length < 3) continue;
    heads.set(h, (heads.get(h) ?? 0) + 1);
    if ((heads.get(h) ?? 0) >= 4) return h;
  }
  return undefined;
}

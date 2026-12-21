// Hopper's judgement: what really happened during a task, from the agent's own hooks.
// Zero tokens: everything here is computed from events Burrow already receives.
//  - verify():   is "done" proven (tests run after the last edit, and passing) or only announced?
//  - loops():    the agent going round in circles (same error, same file over and over)
//  - offTopic(): sensitive files changed that your request never mentioned
//  - receipt():  a short, checkable summary to paste in a pull request
import { basename } from "node:path";
import { testNamesFor, type Tamper } from "./tamper.js";

export interface Step { at: number; tool: string; command?: string; file?: string; ok?: boolean; error?: string; auto?: boolean }
export interface Evidence { at: number; source: string; text: string; ok: boolean }
export interface Verdict {
  status: "proved" | "unverified" | "failed" | "none";
  edits: number; tests: number; testsOk: boolean | null;
  warnings: string[];
  /** Test tampering seen in the agent's own edits (skips, removed or loosened assertions…). */
  tampered: Tamper[];
  /** 0–100: how much you can trust this "done". null when no code changed. */
  score: number | null;
}

const TEST = /\b(test|tests|jest|vitest|pytest|mocha|playwright test|cargo test|go test|rspec|phpunit|npm t\b|tsc\b|typecheck|lint|eslint|ruff|mypy|cargo check|build)\b/i;
const EDIT = /^(edit|write|multiedit|notebookedit|apply_patch|edit_file|write_file|replace)$/i;
const SHELL_WRITE = /\bsed\s+(-\S*i|--in-place)|\bperl\s+-\S*i|(^|[^>&2])>{1,2}\s*(?!\/dev\/null|&)\S|\btee\b|\b(mv|cp|rm|touch|patch|truncate)\s|\bgit\s+(apply|checkout|restore|am|cherry-pick|revert|merge|rebase)\b/;
const isTestFile = (f = "") => /(^|\/)(__tests__|tests?|spec)(\/|$)|\.(test|spec)\.[jt]sx?$|_test\.(go|py)$|test_[^/]*\.py$/.test(f);
const CLAIM = /\b(all (the )?tests (now )?pass|tests (are )?passing|tests pass|everything (works|passes)|build (now )?(passes|succeeds)|verified|fully working|tous les tests passent|les tests passent)\b/i;

export function verify(steps: Step[], finalText?: string, evidence: Evidence[] = [], tampered: Tamper[] = [], ctx: { loop?: boolean; offTopic?: boolean; changedFiles?: number } = {}): Verdict {
  const warnings: string[] = [];
  // shell commands that write files count as changes too (sed -i, redirects, mv, rm, patch…)
  const edits = steps.filter((s) => EDIT.test(s.tool) || (s.command && SHELL_WRITE.test(s.command)));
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
  // targeted test runs that skipped the tests of a changed file
  if (lastTest?.command && /\S+\.(test|spec)\.\w+|\btest_\w+\.py|\w+_test\.(go|py)/.test(lastTest.command)) {
    const changed = [...new Set(edits.map((e) => e.file ?? "").filter(Boolean))];
    for (const f of changed) {
      const names = testNamesFor(f);
      if (names.length && !names.some((n) => lastTest.command!.includes(n))) { warnings.push(`${basename(f)} changed, but the test run only targeted other files`); break; }
    }
  }
  for (const t of tampered) warnings.push(t.detail);
  let score: number | null = null;
  if (edits.length) {
    score = status === "proved" ? 100 : status === "failed" ? 35 : 55;
    score -= Math.min(60, tampered.length * 30) + Math.min(30, (warnings.length - tampered.length) * 15) + (ctx.loop ? 10 : 0) + (ctx.offTopic ? 10 : 0);
    score = Math.max(0, Math.min(100, score));
  }
  // nothing seen by the hooks, but the project did change (a script, a generator…): not proven
  if (!edits.length && (ctx.changedFiles ?? 0) > 0 && !tests.length) { status = "unverified"; score = 55 - Math.min(60, tampered.length * 30); }
  return { status, edits: Math.max(edits.length, ctx.changedFiles ?? 0), tests: tests.length, testsOk: lastTest ? !!lastTest.ok : null, warnings, tampered, score };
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
/** The same receipt as data: the open "agent-receipt" format (docs/agent-receipt.md). */
export function receiptJson(o: { project: string; prompt: string | null; steps: Step[]; verdict: Verdict; ms: number; tokens?: number; evidence?: Evidence[]; agent?: string; checkpoint?: string; hashes?: Record<string, string> }) {
  const files = [...new Set(o.steps.filter((s) => EDIT.test(s.tool) && s.file).map((s) => s.file as string))];
  return {
    format: "agent-receipt/0.1",
    generator: "burrow",
    createdAt: new Date().toISOString(),
    agent: o.agent ?? "claude-code",
    project: o.project,
    task: (o.prompt ?? "").replace(/\s+/g, " ").slice(0, 500),
    durationMs: o.ms,
    tokens: o.tokens ?? null,
    verdict: { status: o.verdict.status, score: o.verdict.score, testsRun: o.verdict.tests, lastTestsOk: o.verdict.testsOk },
    files: files.map((f) => ({ path: f, sha256: o.hashes?.[f] ?? null })),
    commands: o.steps.filter((s) => s.command).map((s) => ({ command: s.command, ok: s.ok ?? null, autoApproved: !!s.auto, at: new Date(s.at).toISOString() })),
    tampering: o.verdict.tampered,
    warnings: o.verdict.warnings,
    evidence: o.evidence ?? [],
    restorePoint: o.checkpoint ?? null,
  };
}

export function receipt(o: { project: string; prompt: string | null; steps: Step[]; verdict: Verdict; ms: number; tokens?: number; evidence?: Evidence[]; checkpoint?: string }): string {
  const files = [...new Set(o.steps.filter((s) => EDIT.test(s.tool) && s.file).map((s) => s.file as string))];
  const cmds = o.steps.filter((s) => s.command).map((s) => `${s.ok === false ? "✗" : "✓"} \`${s.command!.slice(0, 90)}\`${s.auto ? " (auto-approved by rule)" : ""}`);
  // shields.io static badge: label-message-color (spaces as %20, no bare dashes in the message)
  const badge = o.verdict.tampered.length ? "tests%20changed%20to%20pass%3F-red" : o.verdict.status === "proved" ? "verified%20%E2%9C%93%20tests%20passed-brightgreen" : o.verdict.status === "failed" ? "tests%20failing-red" : o.verdict.status === "unverified" ? "not%20verified-orange" : "no%20code%20changes-lightgrey";
  const lines = [
    `![Burrow](https://img.shields.io/badge/Burrow-${badge})`,
    "",
    `**Task:** ${(o.prompt ?? "").replace(/\s+/g, " ").slice(0, 200) || "(no prompt)"}`,
    `**Project:** ${o.project} · ${Math.max(1, Math.round(o.ms / 60000))} min${o.tokens ? ` · ${Math.round(o.tokens / 1000)}k tokens` : ""}${o.verdict.score != null ? ` · trust ${o.verdict.score}/100` : ""}`,
    "",
    `**Files changed (${files.length}):** ${files.slice(0, 20).map((f) => `\`${basename(f)}\``).join(", ") || "none"}`,
    "",
    "**Commands:**",
    ...(cmds.length ? cmds.slice(-15).map((c) => `- ${c}`) : ["- none"]),
    ...(o.evidence?.length ? ["", "**Evidence:**", ...o.evidence.map((e) => `- ${e.ok ? "✓" : "✗"} ${e.source}: ${e.text}`)] : []),
    ...(o.verdict.warnings.length ? ["", "**Warnings:**", ...o.verdict.warnings.map((w) => `- ⚠ ${w}`)] : []),
    "",
    ...(o.checkpoint ? ["", `**Restore point:** \`git checkout ${o.checkpoint.slice(0, 12)} -- .\` puts the project back as it was before the task.`] : []),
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

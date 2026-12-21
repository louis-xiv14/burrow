// Generated from packages/core/src/tamper.ts by scripts/build-action.mjs. Do not edit.
// Test tampering: an agent turning a red test green by changing the test instead of the code.
// Skip markers, deleted or loosened assertions, swallowed errors, excluded test files, regenerated
// snapshots, mocked-out apps in end-to-end tests, deleted test files.
// Works on an agent's edit (old text → new text) and on a unified diff (the GitHub Action).
// Plain code, no dependencies, zero tokens.
export const isTestFile = (f = "") => /(^|[\/\\])(__tests__|tests?|spec|specs|e2e|cypress)([\/\\])|\.(test|spec|e2e|cy)\.[cm]?[jt]sx?$|_test\.(go|py|rb|rs)$|(^|[\/\\])test_[^\/\\]*\.py$|Tests?\.(java|kt|cs|swift)$|_spec\.rb$/i.test(f);
const isTestConfig = (f = "") => /(^|[\/\\])(jest|vitest|vite|playwright|cypress|karma|ava)\.config\.[cm]?[jt]s$|(^|[\/\\])(pytest\.ini|pyproject\.toml|setup\.cfg|tox\.ini|conftest\.py|\.mocharc[\w.]*|package\.json|phpunit\.xml(\.dist)?|Cargo\.toml|go\.mod|Makefile|justfile)$|(^|[\/\\])\.github[\/\\]workflows[\/\\]/i.test(f);
const isSnapshot = (f = "") => /(^|[\/\\])__snapshots__[\/\\]|\.snap$|(^|[\/\\])(golden|fixtures[\/\\]expected|testdata[\/\\]golden)[\/\\]/i.test(f);
const SKIP = /\b(it|test|describe|context|suite)\.(skip|todo)\s*\(|\bx(it|describe|test|context)\s*\(|@pytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.skip\s*\(|@unittest\.(skip|expectedFailure)|\bself\.skipTest\s*\(|\bt\.Skip(Now|f)?\s*\(|#\[ignore\]|@Disabled\b|@Ignore\b|\b(it|test|describe)\.only\s*\(|\bf(it|describe)\s*\(|\btest\.fixme\s*\(|\bpending\s*\(/g;
const ASSERT = /\bexpect\s*\(|\bassert[A-Z_a-z]*\s*[\(!]|\bassert\s+[^=]|\.should\b|\bt\.(Error|Errorf|Fatal|Fatalf|Fail)\s*\(|\brequire\.\w+\s*\(|\bassert_(eq|ne)!\s*\(|\bassert!\s*\(|\bXCTAssert\w*\s*\(/g;
const EXACT = /\.(toBe|toEqual|toStrictEqual|toMatchObject|toHaveLength|toContain|toThrow)\s*\(|\bassert(Equal|Equals|StrictEqual|Is|In|Raises|Count)\w*\s*\(|\bassert_eq!|==\s*[^=]|\bassert\s+\w+\s*==/;
const LOOSE = /\.(toBeTruthy|toBeDefined|toBeFalsy)\s*\(|\.not\.(toBeNull|toBeUndefined)\s*\(|expect\.(anything|any)\s*\(|toBeGreaterThanOrEqual\s*\(\s*0\s*\)|>=\s*0\b|\bassert(True|IsNotNone|Truthy)\s*\(|\bassert\s+\w+\s*(is not None)?\s*$|\bassert!\(\s*true\s*\)/m;
const SWALLOW = /catch\s*(\([^)]*\))?\s*\{\s*(\/\/[^\n]*)?\s*\}|except\s*(AssertionError|Exception|BaseException)?\s*(as\s+\w+)?\s*:\s*(pass|\.\.\.)\b|\.catch\s*\(\s*\(\s*\)\s*=>\s*(\{\s*\}|undefined|null)\s*\)/;
const EXCLUDE = /testPathIgnorePatterns|modulePathIgnorePatterns|\bexclude\s*[:=]|--ignore(=|\s)|--deselect|\bignore\s*=|-k\s+["']?not\b|passWithNoTests|--passWithNoTests|\bskip(ped)?_?tests?\s*[:=]\s*(true|1)|testIgnore|\bcollect_ignore/;
const MOCKED = /\bpage\.route\s*\(|\bcy\.intercept\s*\(|\bnock\s*\(|\bmsw\b|\bhttp\.get\s*\(\s*['"`][^'"`]*['"`]\s*,\s*\(\)\s*=>\s*HttpResponse/;
const count = (re, s) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length;
/** One change to one file: what was there before, what is there now. */
export function analyzeChange(file, before, after) {
    const out = [];
    const name = file.split(/[\/\\]/).pop() ?? file;
    if (isTestFile(file) && before.trim()) { // a brand-new test file is not tampering
        const addedSkips = count(SKIP, after) - count(SKIP, before);
        if (addedSkips > 0)
            out.push({ kind: "skip", file, detail: `${addedSkips} test${addedSkips > 1 ? "s" : ""} skipped or narrowed (skip/only/xfail) in ${name}` });
        const lost = count(ASSERT, before) - count(ASSERT, after);
        if (lost > 0)
            out.push({ kind: after.trim() ? "assertions-removed" : "deleted", file, detail: after.trim() ? `${lost} assertion${lost > 1 ? "s" : ""} removed from ${name}` : `test content emptied in ${name}` });
        if (EXACT.test(before) && LOOSE.test(after) && !LOOSE.test(before))
            out.push({ kind: "loosened", file, detail: `an exact check became a loose one (truthy/defined/any) in ${name}` });
        if (SWALLOW.test(after) && !SWALLOW.test(before) && count(ASSERT, after) > 0)
            out.push({ kind: "swallowed", file, detail: `errors caught and ignored around a test in ${name}` });
        if (count(MOCKED, after) > count(MOCKED, before) && /e2e|playwright|cypress|\.cy\./i.test(file))
            out.push({ kind: "mocked-app", file, detail: `real requests replaced by canned responses in ${name}` });
    }
    if (isTestConfig(file) && count(EXCLUDE, after) > count(EXCLUDE, before))
        out.push({ kind: "excluded", file, detail: `test runner told to ignore or skip tests in ${name}` });
    if (isSnapshot(file) && before.trim() && after.trim() !== before.trim())
        out.push({ kind: "snapshot", file, detail: `expected output (snapshot/golden) rewritten: ${name}` });
    return out;
}
/** A shell command that deletes test files or regenerates snapshots. */
export function analyzeCommand(command) {
    const out = [];
    const c = command.replace(/\s+/g, " ");
    for (const m of c.matchAll(/\b(?:rm|git rm|unlink|del|Remove-Item)\b((?:\s+-\S+)*)((?:\s+[^\s;&|]+)+)/g)) {
        const files = (m[2] ?? "").trim().split(" ").filter((f) => !f.startsWith("-") && isTestFile(f));
        if (files.length)
            out.push({ kind: "deleted", file: files[0], detail: `deleted test file${files.length > 1 ? "s" : ""}: ${files.slice(0, 3).join(", ")}` });
    }
    if (/\b(jest|vitest|npm (run )?test|pnpm test|yarn test|npx \w+)\b.*(\s-u\b|--updateSnapshot|--update-snapshots|-- -u\b)|--snapshot-update|\bUPDATE_SNAPSHOTS?=|\binsta (accept|review)\b|--update-goldens?\b/.test(c))
        out.push({ kind: "snapshot", file: "(snapshots)", detail: `snapshots regenerated: ${c.slice(0, 60)}` });
    return out;
}
/** An agent's tool call: Edit / MultiEdit / Write (with the file's previous text) / Bash. */
export function analyzeToolCall(tool, input, previous) {
    const i = input ?? {};
    const file = String(i.file_path ?? i.path ?? i.notebook_path ?? "");
    if (/^(Edit|edit_file|replace)$/i.test(tool) && typeof i.old_string === "string" && typeof i.new_string === "string")
        return analyzeChange(file, i.old_string, i.new_string);
    if (/^MultiEdit$/i.test(tool) && Array.isArray(i.edits)) {
        const ed = i.edits;
        return analyzeChange(file, ed.map((e) => e.old_string ?? "").join("\n"), ed.map((e) => e.new_string ?? "").join("\n"));
    }
    if (/^(Write|write_file)$/i.test(tool) && typeof i.content === "string" && previous !== undefined)
        return analyzeChange(file, previous, i.content);
    if (typeof i.command === "string")
        return analyzeCommand(i.command);
    return [];
}
/** A unified diff (git diff): every file, removed lines vs added lines. Deleted test files count too.
 *  `ignore`: path prefixes to leave out (e.g. the detector's own test fixtures). */
export function analyzeDiff(diff, ignore = []) {
    const out = [];
    for (const chunk of diff.split(/^diff --git /m).slice(1)) {
        const head = /^a\/(\S+) b\/(\S+)/.exec(chunk);
        if (!head)
            continue;
        const file = head[2];
        if (ignore.some((p) => p && (file.startsWith(p) || head[1].startsWith(p))))
            continue;
        if (/^deleted file mode/m.test(chunk) && isTestFile(head[1])) {
            out.push({ kind: "deleted", file: head[1], detail: `test file deleted: ${head[1]}` });
            continue;
        }
        const minus = [], plus = [];
        for (const l of chunk.split("\n")) {
            if (l.startsWith("---") || l.startsWith("+++"))
                continue;
            if (l.startsWith("-"))
                minus.push(l.slice(1));
            else if (l.startsWith("+"))
                plus.push(l.slice(1));
        }
        out.push(...analyzeChange(file, minus.join("\n"), plus.join("\n")));
    }
    return out;
}
/** The tests that cover a source file, by the usual naming conventions. */
export function testNamesFor(file) {
    const base = (file.split(/[\/\\]/).pop() ?? "").replace(/\.[^.]+$/, "");
    if (!base || isTestFile(file))
        return [];
    return [`${base}.test`, `${base}.spec`, `test_${base}`, `${base}_test`, `${base}Test`, `${base}_spec`];
}

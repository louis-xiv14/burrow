// Runs node:test on every *.test.js of a folder. Node 20 does not expand globs itself, and Windows
// shells don't either, so the file list is built here.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const dir = process.argv[2] ?? "dist/__tests__";
const files = readdirSync(dir).filter((f) => f.endsWith(".test.js")).sort().map((f) => join(dir, f));
if (!files.length) { console.error(`no tests in ${dir}`); process.exit(1); }
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);

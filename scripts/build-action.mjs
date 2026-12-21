// Copies the compiled test-tampering detector into action/ so the GitHub Action runs with no build.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
const src = new URL("../packages/core/dist/tamper.js", import.meta.url);
const out = new URL("../action/tamper.mjs", import.meta.url);
const code = readFileSync(src, "utf8");
if (/^import /m.test(code)) throw new Error("tamper.ts must stay dependency-free for the Action");
writeFileSync(out, "// Generated from packages/core/src/tamper.ts by scripts/build-action.mjs. Do not edit.\n" + code);
console.log("action/tamper.mjs updated");
void copyFileSync;

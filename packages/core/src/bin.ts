#!/usr/bin/env node
import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { burrowHome, loadConfig } from "./config.js";
import { startServer, VERSION } from "./server.js";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = [process.env.BURROW_UI_DIR, resolve(here, "../../ui/public")].find((d) => d && existsSync(join(d, "index.html"))) ?? null;

const cfg = loadConfig();
startServer(cfg, { uiDir, home: burrowHome() })
  .then((s) => {
    console.log(`🦘 Burrow ${VERSION} listening on http://127.0.0.1:${s.port} (0 tokens, local only)${uiDir ? "" : " · UI folder not found"}`);
    const stop = () => { s.close().then(() => process.exit(0)); };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  })
  .catch((err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") console.error(`Port ${cfg.port} is already in use: Burrow may already be running.`);
    else console.error("Burrow could not start:", err.message);
    process.exit(1);
  });

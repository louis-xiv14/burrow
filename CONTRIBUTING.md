# Contributing to Burrow

Thanks for helping Hopper! Burrow is small on purpose: it only adds visuals and light settings on top of Claude, and never uses tokens in Claude Code.

## Setup

```sh
npm install
npm run build
npm test
```

Node.js 20 or newer. The floating Hopper (`packages/pet-macos`) needs macOS and the Xcode Command Line Tools (`xcode-select --install`).

To try changes without spending tokens, replay a recorded Claude Code session into a running daemon:

```sh
node scripts/replay-claude-code.mjs
```

## Layout

- `packages/core`: the local daemon (hook endpoint, sessions, permissions, progress, recap).
- `packages/cli`: installer, uninstaller, background service and the MCP connector.
- `packages/ui`: the pages Hopper lives in (floating Hopper, Mission Control, recap card).
- `packages/pet-macos`: the native transparent window for the floating Hopper.

## Rules

- Everything stays on the user's machine: the daemon listens on 127.0.0.1 only and every API call needs the local token.
- Never rewrite a settings file Burrow cannot parse, always keep a backup, and make uninstall leave nothing behind.
- New mascot art must be original.

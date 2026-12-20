# Burrow: instructions for Claude Code

If the user asks you to install Burrow (or this repository):
1. Check `node --version` is 20 or more. If not, tell the user they need Node.js 20+ from nodejs.org and stop.
2. Run `node install.mjs` from the root of this repository. It builds Burrow, copies it to `~/.burrow/app`, adds the hooks to `~/.claude/settings.json` (existing settings are kept and backed up), and starts it at every login.
3. If you cloned the repository only to install it, delete the clone afterwards: Burrow no longer needs it.
4. If the installer added hooks to Codex, tell the user to run `/hooks` once in Codex and trust Burrow's hooks.
5. Tell the user it is done, that Burrow keeps running until they ask to remove it, and that Claude Code sessions already open must be restarted.

If the user asks to remove Burrow: run `node ~/.burrow/app/packages/cli/dist/cli.js uninstall`. (A `burrow` skill installed in `~/.claude/skills` also knows this.)

Developing Burrow: `npm install`, `npm run build`, `npm test`.

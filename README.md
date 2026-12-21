# 🦘 Burrow: a desktop pet for Claude Code, Codex and Cursor

**A pixel-art kangaroo that acts out what your AI coding agent is doing, live. See at a glance if Claude Code is reading, writing, running tests, waiting for your approval or done, without reading the logs. Zero tokens, open source, macOS, Windows and Linux.**

<p align="center">
<a href="https://github.com/louis-xiv14/burrow/stargazers"><img src="https://img.shields.io/github/stars/louis-xiv14/burrow?style=flat" alt="GitHub stars"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
<img src="https://img.shields.io/badge/tokens-0-blue" alt="Uses zero tokens">
<img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey" alt="macOS, Windows, Linux">
</p>

Hopper sits in the corner of your screen while you work with Claude, Codex, Cursor, Copilot or Gemini. Claude reads a file, Hopper reads. Claude writes code, Hopper types on his little laptop. A test fails, a grey cloud rains on him. Claude needs your permission, Hopper waves an **Allow / Deny** card you can click right there. When the work is done, he celebrates.

In Claude Code, Burrow is **100% passive: it listens to Claude Code's hooks and never uses a single token.**

<p align="center"><img src="docs/demo.gif" width="800" alt="Hopper, a pixel kangaroo, acts out what Claude Code is doing: reading a file, writing code, running tests, asking to approve git push, then celebrating when the task is done."></p>



https://github.com/user-attachments/assets/e2cf6e42-27b6-47be-9814-1ce42632ab58

**Waiting isn't stuck** (1 min): one agent waits for your OK, another one hangs. Hopper tells them apart, and unsticks the second one by himself.

<p align="center"><a href="docs/waiting-vs-stuck.mp4"><img src="docs/waiting-vs-stuck.jpg" width="720" alt="Two panels: Hopper waiting for your approval, and Hopper unsticking an agent whose command hung. Click to watch the one-minute video."></a></p>


## Themes

<p align="center"><img src="docs/winter.gif" width="720" alt="Winter night theme: pixel stars, shooting stars, snow settling on the window and Santa's sleigh crossing the sky."></p>

- **Winter night** (December to February): pixel stars, shooting stars and meteor showers, Santa's sleigh now and then, and snow that settles on the boxes of the app you code in. Your cursor blows it away; clicks go straight through.
- **Christmas**: Hopper wears a Santa hat from December 1 to January 5.
- More themes are on the way. Turn the winter night off with `"snow": "off"` in `~/.burrow/config.json`.

## What Hopper does

- **Acts out every step**: reading, searching, writing, running commands, thinking, waiting for you.
- **Shows the task list** as Claude ticks it off, and **sub-agents** as little kangaroos beside him.
- **Allow / Deny from Hopper**: answer Claude Code's permission prompts without switching windows.
- **One kangaroo per session**: several Claude sessions at once, each with its project name.
- **Sounds** (8-bit, optional) when Claude finishes or needs you.
- **Levels up**: every finished task gives XP; levels unlock items around him (plant, lamp, trophy… up to a golden crown).
- **Daily recap card** after 6 pm: tasks, time, lines changed, streak, as a shareable image.
- **Seasonal events**: Hopper wears a Santa hat from December 1 to January 5. From December to February a winter night falls over the app you code in (Claude, your terminal, Cursor, VS Code…): pixel stars, shooting stars, Santa's sleigh now and then, and snow your cursor blows away. On macOS the snow settles on the window's boxes (with the Accessibility permission); on Windows, and on Linux with X11 and `xdotool`, it settles at the bottom of the window. Clicks go straight through. Turn it off with `"snow": "off"` in `~/.burrow/config.json`.
- **Naps** when Claude is idle, wanders around, wakes up when you click him.

## New in this version

**Hopper the coach** (all local, zero tokens):

- **Proof, not promises**: when a task ends, Hopper checks what really happened. "Verified" if tests ran after the last change and passed, "not verified" if they didn't, "tests failing" if they failed. He also flags an agent that *says* the tests pass without running them, or that edited test files after a failure.
- **Receipt** for every task (files changed, commands run, what was auto-approved, warnings, a badge), saved in `~/.burrow/receipts`, ready to paste in a pull request.
- **Your permission rules**: Hopper answers what your rules cover (`Bash(npm test*)`, `Read`, `Edit(src/**)`), asks you the rest, and offers "always allow?" after you approved the same thing 3 times. Profiles (careful / normal / trust), rules per project, and **team rules** in `.burrow/rules.json` in a repo (their deny rules always apply; their allow rules only once you accept them). Some commands are always asked, whatever the rules: deleting outside the project, sudo, force-push, piping a download into a shell, sending files off your computer, touching keys, `.env` or agent settings.
- **Going in circles**: the same error three times, the same file edited over and over, or a lockfile, migration or CI file changed that your request never mentioned: Hopper tells you.
- **Smarter stall detection**: less patience right after a failure, a bit more after clean steps (capped), and every quiet stretch is logged in `~/.burrow/stalls.jsonl` with the window in place and how it ended, to measure false alarms per tool.
- **While you were away**: come back after 10 minutes and Hopper sums up what happened (tasks done, approvals, commands unstuck, unverified tasks).
- **Emergency pause**: Ctrl+Option+P (Ctrl+Alt+P) pauses every Claude Code agent at once; again to resume.
- **Several questions at once** are queued (1/3…), **tips** at the right time (a full context window, a costly task, a skill that would help, a request you keep repeating), and **this week** in the recap.
- **Evidence API** for other tools (CI, verifiers): `POST /api/evidence` with `{"cwd": "/path/to/project", "source": "CI", "text": "build green", "ok": true}` and the `X-Burrow-Token` header from `~/.burrow/config.json`. The proof shows on Hopper and in the receipt.

- **Auto-unstick**: when a command run by your agent has been silent far past normal (about 7 min for an ordinary command, 26 min for tests or a build), Burrow stops it and the agent gets an error back and carries on by itself. In Claude Code, if the agent then stops, Burrow tells it once to keep going another way. Only processes started by a coding agent are touched, never a command you run yourself. Turn it off in Settings or with `"autofix": "off"`.
- **Stall detector**: Hopper looks around with a "?" then worries with a "!" when the agent goes quiet for too long, with a threshold that depends on what is running (a file read, an edit, a test suite…). The bubble shows the command and how long it has been quiet.
- **Done notification** on your desktop for long tasks, so you can look away.
- **Token count** per task and per day, read locally from Claude Code's transcript (still zero tokens).
- **Ctrl+Alt+Y / Ctrl+Alt+N** answer permission requests from any app.
- **Day history** in the recap, and **Share my day**: a 1200×630 card saved to Pictures, ready for X or Discord.
- **Focus mode**: Hopper only shows up when something needs you.
- **City skylines** under the winter night: Paris, New York or Tokyo, never in front of your message bar.
- **Outfits** unlocked with levels (sunglasses, scarf, headphones, cap), **achievements** (night owl, early bird, streaks…), and **koala, wombat or cat** instead of the kangaroo.
- **Time of day**: Hopper yawns after midnight and has his coffee in the morning.

## FAQ

**What is Burrow?**
Burrow is a free, open-source desktop companion for AI coding agents. Its pixel kangaroo, Hopper, shows what Claude Code, Codex, Cursor, GitHub Copilot CLI, Gemini CLI, Windsurf or OpenCode is doing in real time.

**Does Burrow use tokens or call an AI model?**
No. Burrow only listens to the agents' hooks and runs a tiny local server on 127.0.0.1. It never calls a model, so it costs zero tokens, and nothing leaves your computer.

**How do I see what Claude Code is doing without reading the terminal?**
Install Burrow and Hopper acts out each step: reading a file, writing code, running a command, waiting for permission, failing, or finishing. When the task ends, a recap card shows the tools used, files edited, lines changed and time.

**Can I approve Claude Code permissions without switching windows?**
Yes. When Claude Code asks for permission, Hopper holds up an Allow / Deny card you can click on directly.

**How do I install it?**
Ask Claude Code: "Install Burrow from https://github.com/louis-xiv14/burrow". To remove it, ask Claude to remove Burrow.

**Which tools and systems does it support?**
Claude Code, Claude Desktop conversations, Codex, Cursor, GitHub Copilot CLI, Gemini CLI, Windsurf and OpenCode, on macOS, Windows and Linux, in 20 languages.

## Install

Open Claude Code and say:

> Install Burrow from https://github.com/louis-xiv14/burrow

Claude clones it, runs the installer, and you're done. Burrow starts with your computer and stays until you ask Claude to remove it.

Prefer doing it yourself?

```sh
git clone https://github.com/louis-xiv14/burrow && cd burrow && node install.mjs
```

## Remove

Tell Claude:

> Remove Burrow

It takes out the hooks, the background service, the connector and every file. Your other Claude settings are kept.

## Where it works

| | How Hopper follows it |
| --- | --- |
| **Claude Code** (terminal, and the Code tab of Claude Desktop) | Hooks: passive, 0 tokens, Allow / Deny from Hopper |
| **Claude Desktop conversations** | A small local connector (a few tokens per task) |
| **Codex** (CLI and app) | Hooks, Allow / Deny included. Run `/hooks` once in Codex to trust them |
| **GitHub Copilot CLI** | Hooks |
| **Cursor** | Hooks |
| **Gemini CLI** | Hooks (permission requests show as an alert) |
| **Windsurf** | Cascade hooks |
| **OpenCode** | A plugin |

The installer finds which of these tools you have and adds Burrow to each one, keeping your own settings and making a backup first.

**Floating Hopper:** macOS (native, shows while the Claude app is in front), Windows (shows while the Claude app is in front) and Linux (shows while an agent is working). On Windows and Linux it uses Electron, downloaded once by the installer.

**20 languages**, picked from your computer's language: English, Français, Español, Deutsch, Italiano, Português, Nederlands, Polski, Türkçe, Русский, Українська, 日本語, 中文, 한국어, हिन्दी, العربية, Bahasa Indonesia, Tiếng Việt, ไทย, Svenska. You can change it in the settings page.

## Privacy

Everything stays on your machine. The daemon listens on `127.0.0.1` only, every request needs a random local token, and nothing is sent anywhere. See [SECURITY.md](SECURITY.md).

## Requirements

Node.js 20+ on macOS, Windows or Linux. On macOS 13+, the floating Hopper builds with the Xcode Command Line Tools (`xcode-select --install`).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). You can try changes without spending a token: `node scripts/replay-claude-code.mjs` replays a full Claude Code session into Burrow.

## License

MIT. Burrow is free. If Hopper makes your day, you can support it with GitHub Sponsors.

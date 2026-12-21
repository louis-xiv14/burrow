# 🦘 Burrow

**A pixel-art kangaroo that acts out what your AI coding agent is doing, live.**

Hopper sits in the corner of your screen while you work with Claude, Codex, Cursor, Copilot or Gemini. Claude reads a file, Hopper reads. Claude writes code, Hopper types on his little laptop. A test fails, a grey cloud rains on him. Claude needs your permission, Hopper waves an **Allow / Deny** card you can click right there. When the work is done, he celebrates.

In Claude Code, Burrow is **100% passive: it listens to Claude Code's hooks and never uses a single token.**

<p align="center"><img src="docs/demo.gif" width="800" alt="Hopper, a pixel kangaroo, acts out what Claude Code is doing: reading a file, writing code, running tests, asking to approve git push, then celebrating when the task is done."></p>



https://github.com/user-attachments/assets/e2cf6e42-27b6-47be-9814-1ce42632ab58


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

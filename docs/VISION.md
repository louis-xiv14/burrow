# Burrow: vision and roadmap

## The problem

Coding agents now write a large share of the code that gets committed, and almost nobody fully trusts
it. Surveys in 2026 keep finding the same gap: developers use agents every day, few check the output
every time, and the checks they skip are the ones that matter.

The failures are well documented and they repeat across every tool:

1. **"Done, all tests pass"** for tests that never ran, or ran before the last change.
2. **Test tampering**: a red test turned green by skipping, deleting or loosening it instead of fixing the code.
3. **Destruction**: `rm -rf` on the wrong path, `git reset --hard`, a cleanup that wipes a drive.
4. **Silence**: an agent that waits for you looks the same as an agent that hangs.

## What Burrow is

**The trust layer between developers and their coding agents.** Burrow sits on the agents' own hooks,
checks what really happened, protects what matters, and shows it through a pixel kangaroo you actually
want on your screen.

## Values (they decide what we build)

- **Proof over promises.** A verdict comes from what ran, never from what the agent says.
- **Zero tokens by default.** Nothing Burrow does calls a model unless you turn it on.
- **Local first.** Nothing leaves your machine. No account, no cloud, no telemetry.
- **Every agent.** Claude Code, Codex, Cursor, Copilot, Gemini, Windsurf, OpenCode.
- **Never in the way.** A broken Burrow never breaks the agent: hooks answer fast and fail open, except for the guards you chose.
- **Fun is a feature.** Hopper is why people install it and share it. He stays, and he stays useful.

## Where we stand among other projects

- Pixel visualizers for agents are a crowded space (virtual offices, tamagotchis). Fun, but they only *show*.
- Proof and test-tampering tools exist as single scripts and blog-post hooks. They *check*, but each one covers one thing, for one agent, without a face.
- Usage tools (cost, tokens) proved that local, zero-setup, multi-agent tools spread fast.

**Burrow is the only one that shows, checks, protects and undoes, for every agent, at zero tokens.**
That combination is the moat; Hopper is the distribution.

## What we refuse (so we don't scatter)

- Building another coding agent.
- A required account or cloud service.
- Decoration that doesn't help (the city backdrops were removed for this reason).
- Spending the user's tokens without an explicit opt-in.
- Features no one can explain in one sentence.

## Roadmap

**Now: indispensable (shipped in this version)**
Proof of done with a trust score · test-tampering detection in edits and pull requests (GitHub Action) ·
restore points and one-click undo, shell changes included · guards from real incidents · permission rules
with profiles, project and team rules · open receipt format · CI on Linux, macOS and Windows.

**Next: viral**
A VS Code extension (Hopper and the verdicts next to the code) · a "my agents this week" card worth
sharing · public, opt-in, anonymous benchmarks (which agents loop, fake "done", tamper with tests, per
language) · a student mode that explains each agent step · a teachers' kit (lab: supervising a coding
agent safely).

**Later: sustainable**
Burrow Teams: shared policies, audit export, a self-hosted team dashboard. Everything personal stays free and MIT.

## How we measure

Weekly active installs · tasks verified per week · pull requests running Burrow Verify · false-alarm rate
per tool (from the stall journal, published) · schools and courses using it.

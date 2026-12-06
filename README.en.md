# Archivist — project memory for AI agents

> The agent rediscovers how to build the project every time, trips over the same gotchas and forgets why the code is the way it is. Archivist remembers this for the agent: briefly, backed by evidence in the code, and only what actually saves time.

**English** · [Русский](README.md) · [简体中文](README.zh-CN.md)

[![version](https://img.shields.io/github/v/tag/BeeTrain/archivist?sort=semver&label=version)](https://github.com/BeeTrain/archivist/releases)
[![CI](https://github.com/BeeTrain/archivist/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BeeTrain/archivist/actions/workflows/ci.yml)
[![platforms](https://img.shields.io/badge/platforms-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20OpenCode%20%C2%B7%20Antigravity-blue)](#platforms)
[![license](https://img.shields.io/github/license/BeeTrain/archivist?label=license)](LICENSE)
[![telemetry: none](https://img.shields.io/badge/telemetry-none-brightgreen)](docs/en/privacy.md)

---

## What it is

Archivist is a plugin for **Claude Code**, **Codex**, **OpenCode** and **Google Antigravity**. It watches how the agent works on tasks and saves what will come in handy next time:

- **commands** — how to actually build, check and release the project;
- **gotchas** — what breaks in non-obvious ways and how to do it right;
- **decisions** — what was chosen and why, in ADR format;
- **procedures** — recurring multi-step actions. After they repeat and pass review, they become skills.

In later sessions the agent gets these entries on its own and spends less time, fewer tokens and less context on exploration.

Archivist writes no codebase overviews and does not retell the documentation; it records only what the agent cannot quickly learn from the files. One knowledge base, `.archivist/`, serves all four platforms. There is no telemetry.

To add it to your agent, see [Installation](#installation). You do not need a separate API key: analysis runs under the agent's own sign-in and uses its limits.

## Why

| What research has shown | What Archivist does |
|---|---|
| In the experiments, context files raised inference cost by over 20% on average and generally did not improve task success rates ([arXiv 2602.11988](https://arxiv.org/abs/2602.11988v3)) | Drops what is already written in the project's README, `AGENTS.md` and `CLAUDE.md`. Most tasks produce no entries at all |
| In the same study, agents followed instructions, while repository overviews did not help them find relevant files | Writes no overviews and keeps the always-loaded `core.md` within a strict budget: 60 lines and 6000 characters |
| In a study of 124 PRs, having an `AGENTS.md` was associated with 28.6% lower median runtime and 16.6% fewer output tokens at comparable task completion ([arXiv 2601.20404](https://arxiv.org/html/2601.20404v2)) | Saves the exact commands that worked and the gotchas the agent has already run into |
| Fully rewriting memory with an LLM leads to "context collapse": in an experiment, memory shrank from 18,282 to 122 tokens, and accuracy fell below the starting level ([ACE, arXiv 2510.04618](https://arxiv.org/html/2510.04618)) | Changes entries with targeted `add` / `update` / `reinforce` / `deprecate` operations and merges them with deterministic code, without an LLM |

The full survey is in [PLAN.md](PLAN.md#13-эмпирика-что-реально-экономит-ресурсы) (in Russian).

## How it works

```
 ┌───────────────────┐
 │  agent task       │  prompts, tool targets, command errors, tokens;
 └─────────┬─────────┘  collected without calling the model
           │ 90 s of silence
 ┌─────────▼─────────┐
 │  analysis         │  waste signals → reflect → curate → validate;
 └─────────┬─────────┘  most tasks produce nothing
           │
 ┌─────────▼─────────┐
 │  apply / review   │  high-confidence entries are applied immediately (Claude Code only),
 └─────────┬─────────┘  the rest waits for your decision
           │
 ┌─────────▼─────────┐
 │  ledger           │  .archivist/ledger.jsonl — the source of truth
 └─────────┬─────────┘
           │ render
 ┌─────────▼─────────┐
 │  rules and skills │  core.md, rules for parts of the code, ADRs, skills
 └─────────┬─────────┘
           ▼
   next session: the agent loads the rules itself
```

1. **Collection.** During a task the plugin records what the agent did: prompts, tool targets, command errors, token usage. The model is not called.
2. **Analysis.** When the session goes quiet, Archivist computes waste signals: reads before the first edit, repeated reads, commands that failed and were then fixed, user corrections. Then it asks the model which parts of the task are worth remembering. Trivial tasks are skipped.
3. **Validation.** Deterministic code drops duplicates and what is already written in the project documentation, checks file references and decides what to apply immediately and what to send to review.
4. **Rendering.** Rules that the agent loads on its own are generated from the ledger. `core.md` is loaded at the start of every session. In Claude Code and OpenCode, rules for parts of the code are loaded when the agent works with matching files; in Codex and Antigravity the agent finds them through `recall`.

```
.archivist/ledger.jsonl       operation ledger — the source of truth
.archivist/INDEX.md           one line per entry
.archivist/decisions/         decisions in ADR format
.archivist/config.json        project settings
.archivist/.local/            reports, metrics and queues — this machine only, kept out of git
.claude/rules/archivist/      rules for Claude Code: core.md and rules for parts of the code
.archivist/<platform>/rules/  rules for Codex, OpenCode and Antigravity
.claude/skills/, .agents/skills/, .opencode/skills/   procedures as skills
```

> In Codex, OpenCode and Antigravity, analysis is a single model call over a sanitized digest, and all its results go to review. For details, see [How Archivist works](docs/en/how-it-works.md).

## Platforms

| | Claude Code | Codex | OpenCode | Antigravity |
|---|---|---|---|---|
| Requirements | Claude Code ≥ 2.1.290: terminal, desktop or VS Code | Codex with plugins and command hooks; Codex CLI for analysis | OpenCode 2.2.5 (V2) | Antigravity with plugins, hooks and MCP Apps; `agy` CLI for analysis |
| Package | `plugin/` | `plugin-codex/` | `plugin-opencode/` | `plugin-antigravity/` |
| How knowledge reaches the agent | `core.md` in every session; rules for parts of the code when the agent works with their files | core at session start; the rest through the `recall` skill | core and a selection of rules for the affected files before every model request | `core.md` at session start; the rest through the `archivist-recall` skill |
| Background analysis | on | off, enabled per project | on | off, enabled per project |
| Whose limits it uses | the Claude Code session | Codex CLI | the model provider in OpenCode | `agy` CLI |
| Review | high-confidence entries are applied immediately | everything goes to review | everything goes to review | everything goes to review |
| Interface | status line, toast, `/archivist` report | panel next to the chat | 📚 indicator and panel in Desktop | MCP App panel |

Every platform needs Node.js ≥ 20. The agent carries entries to external memory, whichever memory is connected to it: this works on all four platforms.

## Installation

### Claude Code

In a Claude Code session:

```
/plugin marketplace add BeeTrain/archivist
/plugin install archivist@archivist
```

Then run `/reload-plugins` or start a new session. You can prepare the project with `archivist init` in the session's Bash tool, but this is optional. The full guide is in [Claude Code](docs/en/claude-code.md).

### Codex

```bash
codex plugin marketplace add BeeTrain/archivist
codex plugin marketplace upgrade archivist
codex plugin add archivist-codex@archivist
```

Enable the plugin and allow its hooks in the Codex settings, then invoke the `setup` skill in the project. Background analysis is enabled separately — see [Codex](docs/en/codex.md).

### OpenCode

OpenCode loads the package from a local clone of the repository:

```bash
git clone https://github.com/BeeTrain/archivist.git
```

Add the package path to the project's `opencode.jsonc`:

```json
{
  "plugins": ["/absolute/path/to/archivist/plugin-opencode"]
}
```

Then run `/archivist init`. The OpenCode Desktop indicator and panel are set up separately — see [OpenCode](docs/en/opencode.md).

### Antigravity

Antigravity also loads the package from a local clone, through a symlink:

```bash
ln -s /absolute/path/to/archivist/plugin-antigravity ~/.gemini/config/plugins/archivist
```

Then invoke the `archivist-setup` skill in the project. Background analysis is enabled in the panel or with a command — see [Antigravity](docs/en/antigravity.md).

### Uninstalling

`archivist uninstall` removes the generated rules and skills of the chosen platform; after that, all that is left is to disable the plugin. Details are on the platform page and in [Uninstalling from a project](docs/en/cli.md#uninstalling-from-a-project).

## Quick start

1. **Install the plugin and prepare the project.** In Claude Code, ask the agent to run `archivist init`; in OpenCode, run `/archivist init`; in Codex, invoke the `setup` skill; in Antigravity, `archivist-setup`. Archivist records the build, test and lint commands from `package.json`, `Makefile`, `justfile`, `Cargo.toml` and `go.mod`.
2. **Work as usual.** After a non-trivial task, Archivist proposes entries on its own. In Codex and Antigravity, turn on background analysis first.
3. **Look at the report**: `/archivist` in Claude Code, `/archivist report` or the panel in OpenCode, the panel in Antigravity, `archivist report` in Codex.
4. **Go through the queue** with the `triage` skill. The agent checks technical proposals against the code on its own and asks you only about decisions and removals.
5. **Decide whether to share the knowledge**: you can commit `.archivist/` and the generated rules, or keep them local with `.gitignore`.
6. **Record important things right away** with the `remember` and `decide` skills, without waiting for analysis.

This is what `core.md` looks like; the agent reads it at the start of every session. The template headings are in English, and the entries are written in the language of your prompts:

```markdown
<!-- Generated by Archivist from .archivist/ledger.jsonl. Do not edit: changes are overwritten. -->
# Project knowledge (Archivist)

Facts learned in earlier sessions. Prefer them over re-discovering; if one is wrong, say so. Before exploring, try `archivist recall <words>`.

## Commands
- **Mod type check**: `npx tsc --noEmit -p tsconfig.mod.json`; the root tsconfig does not check the mod code.

## Gotchas
- **Built files are in git**: CI fails if the bundles in `plugin*/` are out of date; run `npm run build` before committing.

## Decisions
Each in full, with its reasons: `.archivist/decisions/ADR-NNNN-*.md`.
- ADR-0003 **The ledger is append-only**: views are regenerated from it, so merge conflicts are trivial.
```

## Documentation

| Page | What it covers |
|---|---|
| [How Archivist works](docs/en/how-it-works.md) | what gets recorded, the entry lifecycle, files in the project, review |
| [Claude Code](docs/en/claude-code.md) · [Codex](docs/en/codex.md) · [OpenCode](docs/en/opencode.md) · [Antigravity](docs/en/antigravity.md) | installation, commands, interface and settings of each platform |
| [Shared CLI](docs/en/cli.md) | `archivist` commands and where they work |
| [Settings](docs/en/configuration.md) | `.archivist/config.json`, budgets and limits |
| [External memory](docs/en/memory.md) | how the agent carries entries to the memory connected to it, consent and commands |
| [Privacy and cost](docs/en/privacy.md) | what is stored on the machine, what goes to the model, what it costs |
| [Development](docs/en/development.md) | building, tests, repository structure |

## FAQ

<details>
<summary><b>Do I need an API key, and how much does it cost?</b></summary>

Analysis does not need a separate key: it runs under your agent's sign-in — the Claude Code session, Codex CLI, the model provider in OpenCode or `agy` CLI. Analysis uses your account's limits or is billed at the provider's rates. Archivist does not connect to memory systems, so you do not need a key for them either.
- Analysis skips trivial tasks.
- Spending is capped by a daily budget.
- In Codex and Antigravity, analysis is off by default.

Details are in [Privacy and cost](docs/en/privacy.md).
</details>

<details>
<summary><b>What leaves my machine?</b></summary>

Only material for analysis goes to the model, and only through your agent. There is no telemetry. The agent carries entries to external memory, whichever memory is connected to it, and only after your consent. Archivist does not know where this memory stores data. See [Privacy and cost](docs/en/privacy.md).
</details>

<details>
<summary><b>Should I commit <code>.archivist/</code>?</b></summary>

You can, if you want to share knowledge with your team: the ledger is append-only, so merge conflicts are trivial. Session data lives in `.archivist/.local/` and does not go into git. If the knowledge should stay local, add the Archivist directories to `.gitignore`. See [Working in a team](docs/en/how-it-works.md#working-in-a-team).
</details>

<details>
<summary><b>Will this bloat the context?</b></summary>

No. `core.md` is limited to 60 lines and 6000 characters, which is about 2000 tokens. Entries over the budget stay only in `INDEX.md` and are available through `recall`. Rules for parts of the code are not loaded up front: Claude Code and OpenCode load them only when the agent works with matching files, and in Codex and Antigravity the agent looks them up through `recall`.
</details>

<details>
<summary><b>Can I use several agents in one project?</b></summary>

Yes. All platforms work with the same `.archivist/`, and each adapter updates the views of its own platform. See [Multiple agents in one project](docs/en/how-it-works.md#multiple-agents-in-one-project).
</details>

<details>
<summary><b>Do I have to go through the review queue?</b></summary>

No. The `triage` skill handles technical proposals on its own. In Claude Code, a command or gotcha proposed a second time is recorded automatically. An unprocessed proposal is deleted after 14 days or 20 analyzed tasks.
</details>

<details>
<summary><b>How is this different from CLAUDE.md, AGENTS.md and memory plugins?</b></summary>

CLAUDE.md and AGENTS.md are written by hand. Archivist complements them:
- finds facts in the agent's work on its own;
- checks them against the code;
- keeps the rules within budget;
- deprecates what has gone out of date.

Memory plugins store session history or facts extracted from it. Archivist stores only the project's commands, gotchas, decisions and procedures, and with your consent the agent carries them to the memory connected to it too, for example OpenViking or mem0.
</details>

<details>
<summary><b>How do I uninstall it?</b></summary>

`archivist uninstall` removes the generated rules and skills of the chosen platform and leaves hand-written files alone. With the `--purge` flag it also deletes `.archivist/` — the ledger, settings and local data of all platforms. After that, disable the plugin in your agent. All the steps are in [Uninstalling from a project](docs/en/cli.md#uninstalling-from-a-project).
</details>

## Status and plans

The current version is on the badge above; the change history is in [CHANGELOG.md](CHANGELOG.md) (in Russian).

- **Claude Code** has the fullest support: automatic application of high-confidence entries, task metrics and comparison with the baseline.
- **Codex, OpenCode and Antigravity** send all analysis results to review. These platforms do not have baseline comparison yet.
- **Carry-over to the agent's memory** works on all four platforms, but the model does it: delivery and verbatim text are not guaranteed; see [External memory](docs/en/memory.md#what-archivist-does-not-guarantee).
- The OpenCode GUI API is experimental; the build has been tested on OpenCode 2.2.5.
- The panel interface is in Russian only for now.

[PLAN.md](PLAN.md) (in Russian) describes adapters for Gemini CLI and Cursor, a shared knowledge layer for several projects and an MCP server for `recall`.

## Contributing

- Report bugs and suggest ideas in an [issue](https://github.com/BeeTrain/archivist/issues/new/choose).
- [CONTRIBUTING.md](CONTRIBUTING.md) explains how to propose a change.
- Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

If Archivist saves you time, give it a ⭐: this makes it easier for others to find.

## License

[MIT](LICENSE) © BeeTrain.

Claude Code, Codex, OpenCode and Google Antigravity are names owned by their respective rights holders. Archivist is an independent project and is not affiliated with them.

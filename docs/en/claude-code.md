# Archivist for Claude Code

**English** · [Русский](../ru/claude-code.md) · [简体中文](../zh-CN/claude-code.md)

In Claude Code, Archivist works as a mod: it collects the task context, starts analysis on its own and shows the result right in the session. This is the most complete version of the plugin: only here are high-confidence entries applied without review, and tasks are compared with the baseline.

## Requirements

- Claude Code ≥ 2.1.290: terminal, desktop or VS Code.
- Node.js ≥ 20 in `PATH`: the `archivist` CLI is a Node script.
- No separate API key is needed: analysis runs under the session's own sign-in.

## Install and update

In a Claude Code session:

```
/plugin marketplace add BeeTrain/archivist
/plugin install archivist@archivist
```

Then run `/reload-plugins` or start a new session.

Preparing the project is optional. To do it, ask the agent to run `archivist init` in the Bash tool: while the plugin is enabled, its CLI is available there as `archivist`. The command:
- creates `.archivist/`;
- records the build, test and lint commands from `package.json`, `Makefile`, `justfile`, `Cargo.toml` and `go.mod`.

To update from the terminal:

```bash
claude plugin marketplace update archivist
claude plugin update archivist@archivist
```

After updating, run `/reload-plugins` or start a new session.

## How it works in Claude Code

- During a task, the mod keeps an activity log without calling the model: prompts, agent answers (up to 2000 characters per turn), tool targets, command errors, loaded rules and token usage.
- When the session goes quiet, the mod starts [background analysis](#background-analysis). High-confidence entries are applied immediately; the rest goes to review.
- Knowledge reaches the agent through Claude Code rules:
  - `.claude/rules/archivist/core.md` is loaded at the start of every session. It is limited to 60 lines and 6000 characters; decisions appear in it as a title and first sentence.
  - `.claude/rules/archivist/<area>.md` holds facts and decisions for a part of the code, with `paths:` in the frontmatter. Claude Code loads such a file only when the agent works with matching files.
  - Procedures become skills in `.claude/skills/archivist-*/SKILL.md`.
- The generated `core.md` tells the agent to look for knowledge with `archivist recall <words>` before exploring the project.
- If you allowed saving knowledge to the agent's memory and something is waiting to be carried, the mod adds one line `Archivist memory: …` to the session-start context, and the status line shows `· N for memory`. For details, see the [External memory](memory.md) page.

## Commands and skills

The mod command `/archivist` is available in the session:

| Command | What it does |
|---|---|
| `/archivist` | full report on the last analyzed task |
| `/archivist status` | how many entries of each type, how many await review, whether there is an open task |
| `/archivist review` | proposals the analyzer was not confident enough to apply itself |
| `/archivist apply <n\|id\|1,3\|all>` | record proposals as is |
| `/archivist skip <n\|id\|1,3\|all>` | reject; a similar addition is not proposed again |
| `/archivist health` | one summary of how Archivist is working in this project: the knowledge base, analyses over the week, failures, spending, unused entries, `lint` findings — and what to do |
| `/archivist stats` | metrics of recent tasks against the baseline and how each entry performs |
| `/archivist recall <words>` | entries on a topic: cheaper than searching the code; searches only the ledger |
| `/archivist edit <id> [--title "…"] [--content "…"] [--why "…"] [--paths "…"]` | fix what was recorded; an empty `--paths ""` removes the path binding |
| `/archivist deprecate <id> --reason "…"` | deprecate an entry; it stays in the ledger with the reason |
| `/archivist log` | background analysis diagnostics: the last lines of the mod log |
| `/archivist memory` | carry-over to the agent's memory: the consent, how many entries are in memory, waiting and deferred; see [External memory](memory.md) |

How the arguments work:
- `apply` and `skip` take numbers from `review`, proposal ids and lists of them separated by commas or spaces. `all` works only as the sole argument.
- After each `apply` or `skip`, the numbers shift.
- An unknown subcommand shows the report. That is why `init` and other CLI commands run in Bash, not through `/archivist`.

Skills:

| Skill | What it does |
|---|---|
| `/archivist:triage` | the agent checks technical proposals against the code and handles them itself, and asks you only about decisions and removals |
| `/archivist:remember [what]` | record a command or gotcha manually |
| `/archivist:decide [what]` | record a decision as an ADR: with its reason and the rejected options |
| `/archivist:memory [retry\|clear]` | carry entries to the memory connected to the agent: save new and changed ones, remove the deprecated ones; `clear` removes everything saved |

CLI commands (`archivist init`, `lint`, `gc`, `doctor` and others) are described in [Shared CLI](cli.md).

## Interface

The analysis result is visible right away:
- a short note in the status line, for example "📚 +2 entries · 1 to review · /archivist";
- a toast;
- a line under the next reply;
- the full report with `/archivist`.

The report lists what was recorded and proposed and the cost of each step.

The `report.mode` key sets the mode:
- `quiet` (default) — status line, toast and a line under the reply;
- `rewake` — the session gets a turn with the report; this costs one short model turn.

## Background analysis

Analysis starts when the session has gone quiet: by default 90 s after a turn (`analyzer.idleSeconds`). It runs in four steps.

1. Waste signals are computed deterministically: reads before the first edit, repeated reads, commands that failed and were then fixed, user corrections. Trivial tasks are skipped (the threshold is `analyzer.minToolCalls`), and most tasks should produce nothing.
2. **reflect.** The main model is asked a short question on top of its own transcript (`$.model.fork`), with the context taken from the prompt cache. reflect runs over the digest, without `fork`, in four cases: the live context is larger than `analyzer.forkMaxContextTokens`; `analyzer.reflect` is `"digest"`; the task is left over from a session that has already ended; `fork` returned an error or an empty reply, or did not answer within 120 seconds.
3. **curate.** The `analyzer.curateModel` model (haiku by default) turns the notes into delta operations on entries: `add`, `update`, `reinforce`, `deprecate`. It sees only the most relevant existing entries.
4. **validate.** Deterministic code shared by all platforms checks the operations and decides what to apply immediately. How this works is described in [How Archivist works](how-it-works.md).

Entries are applied without review only if their confidence is at least `apply.autoConfidence` (0.8) and their type is in `apply.autoTypes`. A command or gotcha proposed again while the first proposal is waiting is recorded automatically (`review.promoteOnRepeat`). Decisions and removals are not applied by a repeat.

The cost of each step is shown in the report and counted against the daily budget `analyzer.maxTokensPerDay`. `fork` reads the session's cached context, so what counts is the cache read and a short reply, followed by curation on haiku. While the subscription's rate-limit window is at least `analyzer.maxRateLimitPercent` percent full, analysis does not start.

## Metrics and diagnostics

Claude Code measures:
- each task: tokens, tools, reads and errors;
- entry use: a rule for a part of the code was loaded, a command was run, analysis confirmed an entry, the agent reported that it helped or was wrong. Loading `core.md` does not count: it is loaded in every session.

This history decides which entries stay in `core.md` when it hits its budget and what `gc` will propose deprecating. For details, see [Usage history](how-it-works.md#usage-history).

- `/archivist stats` — metrics of recent tasks against the baseline and how each entry performs.
- `archivist baseline [--before <date>]` — metrics of the project's sessions before Archivist, gathered from their transcripts.
- `/archivist health` — one summary of how Archivist is working in the project and what to do.
- `/archivist log` — background analysis diagnostics.
- `archivist doctor` — checks Node, the config, the ledger, rule budgets and the Claude Code version.

## Settings

The shared `.archivist/config.json` keys are described on the [Settings](configuration.md) page. These keys take effect only in Claude Code; `apply.autoConfidence` and `apply.autoTypes` are also read by `init` on every platform:

| Key | Default | Meaning |
|---|---|---|
| `analyzer.reflect` | `"fork"` | `fork` — ask the main model on top of its context; `digest` — only haiku over the digest |
| `analyzer.forkMaxContextTokens` | `300000` | with a larger live context, reflect runs over the digest, without `fork`: the cost of `fork` grows with the session |
| `analyzer.curateModel` | `"haiku"` | the model for curation |
| `analyzer.maxRateLimitPercent` | `90` | do not analyze if the rate-limit window is at least this full |
| `analyzer.useCredits` | `false` | analyze even when the subscription window is full (`five_hour`, `seven_day`). Analysis then runs on usage credits and fails without them. The gateway spend limit (`spend_limit`) always applies |
| `apply.autoConfidence` | `0.8` | confidence threshold for applying without review |
| `apply.autoTypes` | `command, gotcha, decision` | which types may be applied without review |
| `review.promoteOnRepeat` | `true` | a command or gotcha proposed again while the first proposal is waiting is applied automatically |
| `report.mode` | `"quiet"` | `quiet` — status line, toast, a line under the reply; `rewake` — the session gets a turn with the report |
| `report.toastMs` | `15000` | how long the toast stays |

The `memory.enabled` and `memory.project` keys are described on the [External memory](memory.md#project-settings) page.

## External memory

Archivist does not connect to memory itself. The agent saves entries to the memory connected to the Claude Code session: an MCP server or a memory plugin. The `/archivist:memory` skill does this: it runs as the last step of `triage`, `remember` and `decide`, and asks for your consent once before the first save. Entries applied by background analysis go to memory after the next work with Archivist or at the start of the next session. Everything about it is on the [External memory](memory.md) page.

## What is stored and what goes to the model

- `.archivist/.local/` keeps session data: task reports with prompt quotes, session ids and token usage, metrics and entry usage history. This directory does not go into git. Until analysis, a task's activity log is kept in the plugin storage, outside the project.
- Data reaches the model only under the session's sign-in. reflect gets a question on top of the session context (or a digest); curate gets the notes and the most relevant existing entries.
- The agent carries entries to external memory, and only after your consent. For details, see the [External memory](memory.md#what-goes-to-memory) page.

The overall picture for all platforms is on the [Privacy and cost](privacy.md) page.

## Limitations

- The mod's background analysis is not covered by eval cases: it is tested live through `/archivist log` and `/archivist stats`.
- The `archivist panel` web panel in the Claude Code profile shows the Codex analysis state, so by default it says "Фоновый анализ выключен" (Background analysis is off), even though the mod analyzes tasks. Check the analysis state in Claude Code with `/archivist health` and `/archivist log`.

## Uninstall

Ask the agent to run this in the Bash tool:

```bash
archivist uninstall
```

The command removes the generated Claude Code rules and skills and leaves hand-written files alone. With the `--purge` flag it also deletes the shared `.archivist/` — the knowledge and local data of all platforms. Then remove the plugin:

```
/plugin uninstall archivist@archivist
```

`uninstall` does not touch entries in external memory. If you need to remove them from there too, call `/archivist:memory clear` before removing the plugin. The complete removal steps are described in [Uninstalling from a project](cli.md#uninstalling-from-a-project).

---

[← All documentation](README.md)

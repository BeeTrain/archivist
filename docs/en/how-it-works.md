# How Archivist works

**English** · [Русский](../ru/how-it-works.md) · [简体中文](../zh-CN/how-it-works.md)

This page describes what is the same on all platforms:
- what knowledge Archivist stores;
- how an entry gets into the rules and leaves them;
- what files appear in the project;
- how knowledge reaches the agent.

The specifics of each platform are described on its page.

## What gets recorded

Archivist stores entries of four types:

| Type | What it is | Example |
|---|---|---|
| `command` | an exact build, test, lint or run command that the agent would otherwise work out on its own | "Mod type check: `npx tsc --noEmit -p tsconfig.mod.json`" |
| `gotcha` | non-obvious project behavior that the agent has already tripped over | "Built files are in git: CI fails if the bundles are out of date" |
| `decision` | a decision made, with its reason and the rejected options | "The ledger is append-only", with its reason |
| `procedure` | a recurring sequence of actions, such as a release or a migration | "Releasing a version: version, tag, CI, update" |

An entry has a title and text; a decision also has a reason. The ledger records:
- the fact itself;
- evidence in the code — the files the entry rests on;
- the id of the task segment the entry came from.

Where entries go:
- Commands, gotchas and decisions not tied to paths go into `core.md`. The agent gets it at the start of a session. Decisions appear there as a title and first sentence, and in full, with the reason, in the ADR `.archivist/decisions/ADR-NNNN-*.md`.
- An entry can be tied to paths (`paths`). Then it goes not into `core.md` but into the rules for that part of the code.
- Procedures become skills.
- `.archivist/INDEX.md` lists all active entries, one line per entry.

Archivist writes no codebase overviews and does not retell the documentation: they do not speed the agent up, and they make every session more expensive ([why](../../PLAN.md#13-эмпирика-что-реально-экономит-ресурсы), in Russian). Only facts that the agent cannot quickly learn from the files are recorded.

## Lifecycle

1. **Collection.** During a task the plugin collects material without calling the model. In Claude Code this is the session activity log; in Codex, OpenCode and Antigravity, a sanitized task digest. What exactly is collected is described on the platform page.
2. **Pause.** When the session has gone quiet, the task is considered finished. The pause is set by the `analyzer.idleSeconds` key, 90 s by default. A new message postpones the analysis.
3. **Signals.** Deterministic code computes waste signals:
   - reads before the first edit;
   - repeated reads;
   - commands that failed and were then fixed;
   - user corrections.

   Trivial tasks are skipped without calling the model. A task is trivial if it has fewer than `analyzer.minToolCalls` (5) tool calls and no edits, failed commands or user corrections. Most tasks should produce nothing.
4. **Analysis.** The model proposes changes to entries:
   - `add` — a new entry;
   - `update` — refine an entry;
   - `reinforce` — confirm that an entry was useful;
   - `deprecate` — take an entry out of the rules.

   In Claude Code, analysis makes two model calls, reflect and curate. In Codex, OpenCode and Antigravity it is a single call over the digest.
5. **Validation (validate).** Shared deterministic code:
   - drops duplicates of ledger entries and facts in the root instructions, README and Markdown files in `docs/`. Guides linked from the README are prioritized within the docs tree. Hidden paths, exclusions and symlinks in `docs/` are skipped. The combined text is capped at 300,000 characters;
   - does not propose again additions you have rejected;
   - checks references to project files and drops excluded paths (`privacy.excludePaths`);
   - masks secrets and truncates text that is too long;
   - decides what to apply immediately and what to send to [review](#reviewing-proposals).
6. **Ledger.** What is applied is appended to `.archivist/ledger.jsonl`. The ledger is append-only: edits, confirmations and deprecations are written as new lines, and old lines do not change.
7. **Views.** `INDEX.md`, ADRs and the platform's rules and skills are regenerated from the ledger. Do not edit them by hand: changes are overwritten on the next render.
8. **The agent's memory.** If you allowed it, the agent carries new and changed entries to the memory connected to it and removes the deprecated ones from it; see [External memory](memory.md).
9. **Next session.** The agent gets the entries; see [How the agent gets knowledge](#how-the-agent-gets-knowledge).

A procedure is proposed only after a sequence of actions has repeated. The first time, analysis only remembers it as a candidate. Procedures from analysis always go through review, even if you add `procedure` to `apply.autoTypes`.

Entry states:
- **Active** — goes into the rules.
- **Stale** — all the evidence files have been deleted or renamed. The entry is marked in `INDEX.md` and does not go into the rules until at least one file returns or the entry is updated.
- **Deprecated** — after `deprecate`. It stays in the ledger together with its reason but disappears from the rules and from `INDEX.md`.

## What appears in the project

```
.archivist/
  ledger.jsonl                 operation ledger, the source of truth (append-only)
  config.json                  project settings
  INDEX.md                     one line per entry
  decisions/ADR-NNNN-*.md      decisions in ADR format
  codex/rules/                 rules for Codex
  opencode/rules/              rules for OpenCode
  antigravity/rules/           rules for Antigravity
  .gitignore                   keeps .local/ out of git
  .local/                      this machine only
.claude/rules/archivist/       rules for Claude Code: core.md and files for parts of the code
.claude/skills/archivist-*/    procedures for Claude Code
.agents/skills/archivist-*/    procedures for Codex and Antigravity
.opencode/skills/archivist-*/  procedures for OpenCode
```

| Path | Who writes it | Git |
|---|---|---|
| `.archivist/ledger.jsonl` | `init`, `add`, `edit`, `deprecate`, `apply`, `gc --apply`; in Claude Code, also analysis when it applies entries without review | can be committed |
| `.archivist/config.json` | `init`; `analysis enable` and `disable` in Codex, OpenCode and Antigravity; initialization from the Antigravity panel | can be committed |
| `.archivist/INDEX.md`, `.archivist/decisions/` | rendering on any platform | can be committed |
| `.archivist/.gitignore` | the first write to `.archivist/` on any platform, even without `init` | can be committed |
| `.claude/rules/archivist/`, `.claude/skills/archivist-*/` | Claude Code | can be committed |
| `.archivist/codex/rules/`, `.agents/skills/archivist-*/` | Codex: at `SessionStart` and from the CLI | can be committed |
| `.archivist/opencode/rules/`, `.opencode/skills/archivist-*/` | OpenCode | can be committed |
| `.archivist/antigravity/rules/`, `.agents/skills/archivist-*/` | Antigravity: at `SessionStart`, from the CLI and from the panel | can be committed |
| `.archivist/.local/` | analysis, review, metrics, collection and queues of all platforms | excluded from git |

What is in `.local/` is described on the [Privacy and cost](privacy.md#what-is-stored-on-your-machine) page.

Outside the project:
- Claude Code keeps the day's analysis spending, the mod log and the activity log of tasks not yet analyzed in the plugin storage, in the Claude Code settings directory.
- Antigravity keeps the panel's project list and the project directories of recent conversations in `~/.gemini/antigravity/archivist-state.json`.

Archivist does not change `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, the root `.gitignore` or the settings of the agents themselves.

`.archivist/` can appear even without `archivist init`:
- Claude Code starts writing in any project from the first analyzed task.
- Codex writes in any repository where the plugin runs. Hooks save event metadata, and `SessionStart` writes `INDEX.md` and `core.md` even if the ledger is empty.
- Antigravity writes event metadata, and rules only when the ledger has entries.
- OpenCode writes rules only if the ledger already exists, and task digests while analysis is on.

Set `"enabled": false` in `.archivist/config.json` to stop task collection and analysis for a project. Claude Code reloads the setting at turn start and completion and discards the open task when disabled. Existing rules remain.

## How the agent gets knowledge

| Platform | At session start | Entries for parts of the code | Procedures |
|---|---|---|---|
| Claude Code | Claude Code itself loads `.claude/rules/archivist/core.md` | a rule file with `paths:` is loaded when the agent works with matching files | skills in `.claude/skills/` |
| Codex | the `SessionStart` hook passes core to the agent | the `recall` skill | skills in `.agents/skills/` |
| OpenCode | core is injected before every model request | injected there too: a selection of rules for the affected files, at most `budgets.pathFileChars` | skills in `.opencode/skills/` |
| Antigravity | the `SessionStart` hook injects core through `injectSteps` if the ledger is not empty | the `archivist-recall` skill | skills in `.agents/skills/` |

- On all platforms the agent can search the ledger itself: `archivist recall <words>`, the recall skill or `/archivist recall`. The generated core tells it to do this before exploring.
- core is limited by `budgets.coreLines` and `budgets.coreChars`: 60 lines and 6000 characters.
  - If the entries do not all fit, the ones that usage history shows to be most useful stay. In a tie, commands come before gotchas, and gotchas before decisions.
  - The remaining entries are listed in `INDEX.md`, and the end of core says how many there are.
- Usage history builds up mainly in Claude Code. On other platforms there is almost none, and the order is set by the type and age of the entry.

## Reviewing proposals

A proposal is a change that analysis did not apply on its own. It waits for a decision in `.archivist/.local/proposals/`. Each copy of the project has its own queue, shared by all platforms of that copy.

What goes to review:
- In Claude Code, what the analyzer did not apply automatically: uncertain facts, procedures, entries with masked secrets and changes that need sign-off. The threshold is set by `apply.autoConfidence` and `apply.autoTypes`.
- In Codex, OpenCode and Antigravity, all analysis results, including updates and confirmations of entries.

You do not have to go through the queue, and you do not need to dig into every technical proposal:

- **The triage skill:** `/archivist:triage` in Claude Code, `triage` in Codex, `archivist-triage` in OpenCode and Antigravity. The agent checks commands and gotchas against the code and handles them itself. It asks you only about decisions and removals, one line each, in plain language.
- **Manually.** The `review`, `apply` and `skip` commands are in `/archivist` in Claude Code and OpenCode, and on any platform in the [CLI](cli.md). The OpenCode and Antigravity panels have "Принять" (Accept) and "Отклонить" (Reject) buttons for this. The Codex panel and the CLI web panel only show the queue.
- **In Claude Code, a repeat confirms the proposal.** If a command or gotcha is proposed again while the first proposal is waiting, it is recorded automatically. Decisions and removals are not applied this way. In Codex, OpenCode and Antigravity, repeated proposals also wait for review.
- **Lifetime.** An unprocessed proposal is deleted after 14 days or 20 analyzed tasks (`review.expireDays`, `review.expireTasks`). The deadlines are checked when analysis runs. In Claude Code, trivial tasks skipped without a model call count too. An important fact can come up again.

`apply` records a proposal as is, ignoring the confidence thresholds. `skip` rejects it. A rejected addition is remembered, and an entry with similar wording is not proposed again. The same rejected update and a rejected retirement of that entry are also remembered.

## Self-checks and maintenance

- **Validation before writing** — the validate step in the [lifecycle](#lifecycle).
- **Stale entries.** If all evidence files of an entry are deleted or renamed, the entry is marked as stale in `INDEX.md`. It does not go into the rules until at least one file returns or the entry is updated.
- **Self-correction in Claude Code.** If the agent has reported in at least two tasks that an entry misled it, and such reports outnumber the positive ones, analysis proposes deprecating it. A human decides: removing knowledge is riskier than adding it.
- **Metrics.**
  - Claude Code measures each task and the use of entries and compares tasks with the baseline; see [Metrics and diagnostics](claude-code.md#metrics-and-diagnostics).
  - In Codex and Antigravity, event delivery and the analysis state are shown by the `collection` and `archivist-collection` skills.
  - In OpenCode, the analysis state is visible in the panel and through `analysis status`.

Maintenance commands are available on all platforms:

| Command | What it does |
|---|---|
| `lint` | looks for duplicates and contradictions, stale entries, decisions without a reason, entries judged wrong more often than helpful, and budget overflow; exits with code 1 on such a finding. The hint about an entry that cites no file does not affect the exit code |
| `doctor` | checks the installation: Node, `.archivist/`, `config.json`, the ledger, rule budgets and stale entries |
| `health` | one summary of how Archivist is working in the project and what to do |
| `render` | regenerates the platform's views from the ledger |
| `gc [--days N] [--apply] [--force]` | 60 days by default. Applying with incomplete history requires `--force` |

### Usage history

`.archivist/.local/usage.json` stores how each entry performs:
- in how many tasks its rule was loaded for a part of the code;
- in how many tasks the entry was used: the recorded command was run or analysis confirmed the entry;
- when the entry was last used;
- what the agent reported about its usefulness or harm.

Only analysis writes this history. `core.md` uses it to choose entries when it hits its budget; the core that Codex and OpenCode inject into the session ignores it. `gc` also uses it to choose entries to deprecate:
- For `gc`, an entry counts as alive if, within the period, its command ran successfully, analysis confirmed it, the agent gave feedback on it, or it was created or edited. A command counts when the last part of the Bash line starts with the first two or three words of the recorded command; a one-word command such as `make` never counts. A rule being loaded does not count as use.
- `gc` does not touch decisions.

Almost all of this history is collected by Claude Code. In Codex, OpenCode and Antigravity:
- analysis does not apply confirmations and gets almost no feedback;
- tasks skipped as trivial, postponed by the budget or collected with analysis off write nothing;
- only a command run in a task whose analysis started counts as use, even if the analysis ended with an error.

`gc` needs old and recent measured tasks and at least one rule load or entry evaluation before recommending retirement. With insufficient history, `gc --apply` exits with code 1. `--force` lists candidates, and `--apply --force` retires them based on the available history.

## Multiple agents in one project

- All platforms work with the same `.archivist/` knowledge base: the ledger, settings, `INDEX.md` and ADRs are shared. Each platform generates its own rules and skills from the ledger. So knowledge recorded in Codex is also seen by Claude Code in the next session.
- Writes to the knowledge base are protected by the `.archivist/.local/lock/` lock, so parallel sessions of different agents do not corrupt the ledger.
- Each platform analyzes its own tasks under its own policy: Claude Code applies high-confidence entries itself; the others send everything to review. The queue is shared, and you can go through it from any platform.
- Codex and Antigravity write procedures to the shared `.agents/skills/` directory. Running `uninstall` for one of them also deletes the other's procedures, and the other restores them at the start of its next session.
- Each platform carries entries to the agent's memory itself: the consent and the books on what was sent are separate for each; see [External memory](memory.md).

## Working in a team

- **What to commit.** To share knowledge with your team, commit `.archivist/` and the generated rules and skills of the platforms you use. Check the contents before committing. If the knowledge should stay local, add these directories to `.gitignore`.
- **What stays personal.** Prompts, ids, token usage, digests, the review queue and usage history live in `.archivist/.local/`, which is excluded from git. The team shares only what has made it into the ledger.
- **Reviewing knowledge.** The ledger is plain-text JSONL, one operation per line. So knowledge changes show up in an ordinary diff and are reviewed together with the code.
- **Merge conflicts.**
  - In `ledger.jsonl`, keep the lines from both sides, then run `archivist render` and `archivist lint`.
  - The same `render` resolves conflicts in generated files: views are regenerated from the ledger.
- **Settings.** `config.json` is shared by the team. The consent to carry entries to the agent's memory is each person's own: it lives in `.archivist/.local/` and does not go into git.
- **`gc --apply`.** The command decides based on the local usage history but writes to the shared ledger; see [Usage history](#usage-history).

---

[← All documentation](README.md)

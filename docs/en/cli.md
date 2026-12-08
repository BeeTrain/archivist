# Shared CLI

**English** · [Русский](../ru/cli.md) · [简体中文](../zh-CN/cli.md)

Archivist has one CLI for all platforms. It works with the project's knowledge base and with the views of the chosen platform. Session commands (`/archivist` in Claude Code and OpenCode) and skills are described on the platform pages.

## How to run it

- **Claude Code.** While the plugin is enabled, the CLI is available to the agent in the session's Bash tool as `archivist`. Ask the agent to run a command, for example `archivist doctor`.
- **Codex, OpenCode and Antigravity.** The command runs as `node <plugin-root>/bin/archivist <command>`.
  - `<plugin-root>` is the platform's package directory: `plugin-codex/`, which Codex installs, and for OpenCode and Antigravity, `plugin-opencode/` and `plugin-antigravity/` in the repository clone.
  - The package CLI selects its platform's profile automatically.
  - The easiest way is to ask the agent to run the commands: Archivist skills know where the package is.
- **Repository clone.** In a clone, the shared CLI `plugin/bin/archivist` works too. By default it writes Claude Code views; `--target` selects another platform.

Common flags:

| Flag | Meaning |
|---|---|
| `--root <dir>` | project directory: the nearest directory up from the given one that contains `.git` or `.archivist` is used. Without the flag, the search starts from the current directory. Only the form with a space works: `--root=<dir>` is not recognized |
| `--target <platform>` | `claude`, `codex`, `opencode` or `antigravity`: whose views to write. By default, the package's platform, and `claude` for `plugin/bin/archivist` |

`archivist help` prints the list of commands. So do `--help`, `-h` and running without a command. For an unknown command, the CLI answers `unknown command` and prints the same list.

Exit codes:

| Code | When |
|---|---|
| `0` | the command succeeded |
| `1` | `lint` found problems, `doctor` found a failed check, `add` recorded nothing, `edit` or `deprecate` found no active entry, `deprecate` has no `--reason`, or `--target` has an invalid value |
| `2` | invalid arguments, an unknown command, or `apply` or `skip` found no matching proposals |

## Commands for all platforms

| Command | What it does |
|---|---|
| `archivist init` | creates `.archivist/` with `config.json` and `.gitignore` if they are missing; records the build, test and lint commands from `package.json`, `Makefile`, `justfile`, `Cargo.toml` and `go.mod`; generates the platform's views |
| `archivist status` | how many commands, gotchas and decisions there are, how many entries are deprecated, how many proposals await review and which report is the latest |
| `archivist report [file]` | the latest report from `.archivist/.local/reports/` or the given one |
| `archivist review [--json]` | the proposal queue; `--json` gives stable ids for the agent to process |
| `archivist apply <n\|id\|1,3\|all>` | record proposals as is |
| `archivist skip <n\|id\|1,3\|all>` | reject proposals; a similar addition is not proposed again |
| `archivist add --type <command\|gotcha\|decision\|procedure> --title "…" --content "…" [--why "…"] [--paths a,b] [--evidence f1,f2]` | record knowledge manually; a decision needs `--why` |
| `archivist edit <id> [--title "…"] [--content "…"] [--why "…"] [--paths a,b]` | fix an entry; an empty `--paths ""` removes the path binding |
| `archivist deprecate <id> --reason "…"` | deprecate an entry; it stays in the ledger with the reason |
| `archivist recall <words>` | search the ledger (BM25); the agent calls it instead of exploring |
| `archivist memory [status\|pending\|done\|skip\|allow\|deny\|none\|clear]` | the books on carrying entries to the agent's memory: what is waiting, what is done and the person's consent; see [External memory](memory.md#commands) |
| `archivist stats` | task metrics and entry use: up to 15 entries that have a history |
| `archivist health` | one summary: the knowledge base, analyses, failures, spending, unused entries, `lint` findings — and what to do |
| `archivist lint` | duplicates and contradictions, stale entries, decisions without a reason, entries judged wrong more often than helpful, budget overflow |
| `archivist gc [--days N] [--apply] [--force]` | 60 days by default. Applying with incomplete history requires `--force` |
| `archivist render` | regenerates the platform's views from the ledger |
| `archivist doctor` | checks Node, `.archivist/`, `config.json`, the ledger, rule budgets and stale entries; in the Claude Code profile, also the Claude Code version |
| `archivist panel` | a local read-only web panel, see [Web panel](#web-panel) |
| `archivist uninstall [--purge]` | removes the platform's views, see [Uninstalling from a project](#uninstalling-from-a-project) |

How the arguments work:
- `apply` and `skip` take numbers from `review`, proposal ids and lists of them separated by commas or spaces: `apply 1 3` is the same as `apply 1,3`. `all` works only as the sole argument. After each `apply` or `skip`, the numbers shift.
- `apply` records a proposal regardless of the `apply.*` thresholds.
- `--paths` takes comma-separated glob patterns. An entry that has them goes not into `core.md` but into the rules for those paths.
- `--evidence` lists the project files the entry rests on. If they disappear, the entry becomes stale.
- Text and reasons longer than `budgets.maxContentChars` are truncated with "…". The limit is 400 characters, and 1500 for the text of a procedure. An update of a procedure by analysis truncates its text to the general limit. A title is truncated after 120 characters.
- `init` passes the commands it finds through the same `apply.*` thresholds as analysis. If you raise `apply.autoConfidence` above 0.85 or remove `command` from `apply.autoTypes`, `init` records nothing and reports that it found no new commands.
- `archivist recall` and `/archivist recall` search only the ledger.
- `add`, `apply`, `edit` and `deprecate` end their output with the line `Archivist memory: …` if entries are waiting to be carried to the agent's memory and the consent is "yes" or "not asked". The agent runs the `memory` skill on this line.

`health` and `gc` rely on usage history, which builds up almost exclusively in Claude Code. On other platforms only a command run in an analyzed task counts as use, so `gc` will propose deprecating almost all gotchas and procedures older than the period. Review the list before `--apply`. For details, see [Usage history](how-it-works.md#usage-history).

## Platform-specific commands

| Command | Claude Code | Codex | OpenCode | Antigravity |
|---|---|---|---|---|
| `baseline [--before <date>]` | yes | — | — | — |
| `analysis [status\|enable\|disable]` | — | yes | yes | yes |
| `analysis run` | — | yes | — | yes |
| `collection` | — | yes | same as `analysis` | yes |
| `register` | — | — | — | yes |
| `--root` for these commands | yes | no | no | yes |

- Only the CLI of the platform's package (`node <plugin-root>/bin/archivist`) has these commands; `plugin/bin/archivist --target …` does not.
- `baseline` gathers metrics of the project's sessions before Archivist from Claude Code transcripts. On other platforms the command reports that it is unavailable.
- Without `--root`, a command works with the project in the current directory, so run it from the project directory. In Codex, `analysis --root` fails with an error, while after an action (`analysis enable --root`) and in `collection` the flag is silently ignored. In OpenCode, `analysis --root` also fails with an error, and after `status`, `enable` or `disable` the flag is ignored.
- `analysis run` in Codex processes the queue while it has scheduled tasks, including retries postponed by 15 minutes, so it can run for a long time. In Antigravity, `analysis run` makes one pass over the queue.
- `register` adds the project to the Antigravity panel's project list. `init`, `add`, `status` and `panel` from the Antigravity CLI also register the project.
- `/archivist log` is a command of the Claude Code mod; the CLI does not have it. `/archivist memory` in Claude Code shows the same as `archivist memory status`.

## Web panel

`archivist panel [--root <project>]` starts a local page:
- The server listens only on `127.0.0.1` on a random port. The address contains a random access token; do not commit it.
- The process must be left running. Ctrl+C ends it.
- The panel shows entries, search, the review queue and the analysis state. It does not change the knowledge base.
- The interface is in Russian only for now.

The analysis block depends on the profile:
- in Codex, OpenCode and Antigravity, the panel shows the queue of its own platform;
- in the Claude Code profile, the panel mistakenly shows the Codex analysis state, usually "Фоновый анализ выключен" (Background analysis is off).

In Codex, the `panel` skill opens this same panel. OpenCode Desktop and Antigravity have their own panels, described on the platform pages.

## Uninstalling from a project

`archivist uninstall` removes the generated views of the chosen platform:

| Platform | Rules | Procedures |
|---|---|---|
| Claude Code | `.claude/rules/archivist/*.md` | `.claude/skills/archivist-*/` |
| Codex | `.archivist/codex/rules/*.md` | `.agents/skills/archivist-*/` |
| OpenCode | `.archivist/opencode/rules/*.md` | `.opencode/skills/archivist-*/` |
| Antigravity | `.archivist/antigravity/rules/*.md` | `.agents/skills/archivist-*/` |

What is removed and what stays:
- Only files with Archivist's generation mark are removed; hand-written files stay. A directory is removed only if it has become empty.
- Without `--purge`, the ledger, settings, `INDEX.md`, ADRs, `.archivist/.local/`, the views of other platforms, the Antigravity panel's project list and entries in external memory stay. The command reminds you what is left, how many entries are in the agent's memory and how to remove the plugin.
- Codex and Antigravity share the `.agents/skills/` directory. Running `uninstall` for one of them also deletes the other's procedures, and the other restores them at the start of its next session.
- `--purge` also deletes the whole `.archivist/` directory:
  - the ledger, settings, `INDEX.md` and ADRs;
  - the local data of all platforms;
  - the Codex, OpenCode and Antigravity rules, because they live inside `.archivist/`.
- After `--purge`, the views of other platforms outside `.archivist/` stay: `.claude/rules/archivist/`, `.claude/skills/archivist-*/`, `.opencode/skills/archivist-*/` and `.agents/skills/archivist-*/`.
- An enabled plugin creates `.archivist/` again in the next session. Codex does this at every `SessionStart`.

To remove Archivist from a project completely:

1. If entries went to external memory, call the `memory` skill with the argument `clear` on every platform where you gave consent. `uninstall` does not touch external memory, and after `--purge` the books on what was sent are deleted, so you would have to remove the items by hand.
2. On each platform where the plugin is installed, run `uninstall` and disable its plugin.
3. Delete `.archivist/`: with `uninstall --purge` before you disable the last plugin, or by hand.

---

[← All documentation](README.md)

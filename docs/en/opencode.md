# Archivist for OpenCode

**English** · [Русский](../ru/opencode.md) · [简体中文](../zh-CN/opencode.md)

The plugin for **OpenCode 2.2.5 (V2)** shares the `.archivist/` knowledge base with the versions for Claude Code, Codex and Antigravity. Background analysis in OpenCode is on by default.

## Requirements

- OpenCode **2.2.5 (V2)**. V1 is not supported.
- Node.js ≥ 20 in the `PATH` of the OpenCode server: `/archivist` commands run the package CLI through `node`. Background analysis runs inside the OpenCode server and does not start the CLI.
- The indicator and panel work in OpenCode Desktop.
- Analysis uses the model provider configured in OpenCode.

## Install and update

OpenCode loads the package from a local directory: a clone of the repository or a copy of the package. The built files are already in the package, so no build is needed. To update, pull the new version into the clone (`git pull`) or update the copy.

### For one project

```bash
git clone https://github.com/BeeTrain/archivist.git
```

Add the package path to `plugins` in the `opencode.jsonc` of the project where you want Archivist, keeping the other settings:

```json
{
  "plugins": ["/absolute/path/to/archivist/plugin-opencode"]
}
```

Open the project in OpenCode and run `/archivist init`, then `/archivist analysis status`. The plugin adds the `archivist` tool and the `archivist-recall`, `archivist-remember`, `archivist-decide`, `archivist-triage` and `archivist-memory` skills.

### For all projects

You can add the same path to the global `~/.config/opencode/opencode.jsonc`. Then the Desktop interface loads together with the package, and a separate `ui/` entry is not needed.

### Desktop interface

Desktop loads visual parts from the plugins of its background server. If the package is added only to a project's `opencode.jsonc`, add the path to the **`ui/` subdirectory** of the same package to `plugins` in the global `~/.config/opencode/opencode.jsonc`:

```json
{
  "plugins": ["/absolute/path/to/archivist/plugin-opencode/ui"]
}
```

This `ui/` entry adds only the interface: collection and analysis still run only in projects that have the main plugin. Do not add both the main package globally and the `ui/` entry.

### A copy of the package

You can copy the `plugin-opencode/` directory into the project, for example into `.opencode/plugins/archivist`, and put the path to the copy in `plugins`. The copy must contain `package.json`, `index.js`, `bin/`, `skills/` and `ui/`. In that case, point the Desktop interface to the copy's `ui/` subdirectory:

```json
{
  "plugins": ["/absolute/path/to/project/.opencode/plugins/archivist/ui"]
}
```

The copy does not update itself: replace it when a new Archivist version comes out.

## How it works in OpenCode

- Before every model request, core and a limited selection of rules for the files the task has already read or changed are injected.
- The plugin collects sanitized requests, reply texts, tool targets, short errors and metrics. The contents of files read, patches and the model's reasoning are not collected.
- Collection is limited to the main session of the current directory. Subagents and sessions of other projects are not mixed in.
- If you allowed saving knowledge to the agent's memory and something is waiting to be carried, one line `Archivist memory: …` is added there too; see [External memory](memory.md).
- Rules are written to `.archivist/opencode/rules/`, and procedures to `.opencode/skills/`. Claude Code and Codex files are not changed.

## Commands and skills

The `/archivist <subcommand>` command and the `archivist` tool with the same subcommands are available in the session. Unlike in Claude Code, `/archivist` without arguments shows the **status**, and the report is requested explicitly with `report`.

| Command | What it does |
|---|---|
| `/archivist` / `/archivist status` | the number of entries and of proposals awaiting review |
| `/archivist init` | prepare the project and record commands from manifests |
| `/archivist recall <words>` | find knowledge on a topic |
| `/archivist memory [status\|pending\|done\|skip\|allow\|deny\|none\|clear]` | the books on carrying entries to the agent's memory; see [External memory](memory.md#commands) |
| `/archivist review [--json]` | show the review queue; `--json` returns stable ids for the agent to process |
| `/archivist apply <n\|id\|1,3\|all>` / `/archivist skip <n\|id\|1,3\|all>` | accept or reject proposals |
| `/archivist add …` / `/archivist edit <id> …` / `/archivist deprecate <id> --reason …` | record knowledge, fix it or deprecate it; arguments as in the [shared CLI](cli.md) |
| `/archivist report` | the project's latest report from the shared reports directory; the panel shows the latest OpenCode analysis separately |
| `/archivist health` / `/archivist stats` | summaries of the knowledge base and metrics from the shared CLI; the set of diagnostics differs from the Claude Code mod's |
| `/archivist lint` / `/archivist gc` / `/archivist render` / `/archivist doctor` | checking and maintaining the knowledge base, regenerating rules, diagnosing the installation |
| `/archivist analysis [status\|enable\|disable]` | shows the state of background analysis, or enables or disables it; `collection` does the same |
| `/archivist help` | list of commands |
| `/archivist-panel` | open the panel in OpenCode Desktop; it also opens when you click 📚 |

How these commands work:
- The result of `/archivist …` is added to the session queue without running the model, and the agent gets it the next time the session continues. If the agent needs the result right away, use the `archivist` tool.
- `/archivist` works only in the main session of the project the plugin is installed in.
- `panel`, `baseline`, `uninstall` and `log`, as well as the `--root` and `--target` flags, are not available through `/archivist`:
  - the `panel` web panel and `uninstall` are run from the terminal with `node <plugin-root>/bin/archivist`, where `<plugin-root>` is the path to `plugin-opencode/`;
  - `log` has not been ported yet;
  - `baseline` is not implemented for OpenCode.

Ask the agent to invoke a skill by name:

| Skill | What it does |
|---|---|
| `archivist-recall` | search for knowledge before exploring the project; after the ledger, the agent searches for the same words in the connected memory |
| `archivist-remember` | save an exact command or a non-obvious gotcha |
| `archivist-decide` | record an agreed decision and its reasons as an ADR |
| `archivist-triage` | check technical proposals against the code; get the user's approval for decisions and removals |
| `archivist-memory` | carry entries to the memory connected to the agent; `retry` takes the deferred ones, `clear` removes what was saved |

## Interface

In OpenCode Desktop, an indicator appears above the input field: the number of entries, the review queue and the analysis state, for example "📚 12 записей · 1 на ревью" (📚 12 entries · 1 to review). If the connection to the server is lost, it shows "📚 Архивист · нет связи" (📚 Archivist · no connection). Until the first data arrives, there is no indicator.

Clicking the indicator opens the "📚 Архивист" (📚 Archivist) panel. The `/archivist-panel` command and the "📚 Архивист" item in the side tabs menu also open it. The panel has:
- the "Записи" (Entries), "Ревью" (Review) and "Последний отчёт" (Latest report) tabs;
- the "Поиск по знаниям" (Search knowledge) search field;
- the "Обновить" (Refresh) button.

You can accept each proposal in the queue with "Принять" (Accept) or reject it with "Отклонить" (Reject). Decisions, removals and entries that replace existing ones are marked "На ваше усмотрение" (At your discretion), the rest "Предложение анализатора" (Analyzer proposal).

After analysis, an "Архивист завершил анализ" (Archivist has finished the analysis) notification appears with an "Открыть" (Open) button.

Panel behavior:
- the data refreshes every two seconds by reading the knowledge base of the current project;
- when you switch projects, the previous data is hidden;
- displaying data does not call the model.

You cannot add, edit or deprecate entries, or enable analysis, in the panel: the `/archivist` commands are for that.

The interface is in Russian only for now. The OpenCode GUI API is experimental; the build has been tested on OpenCode Desktop 2.2.5.

## Background analysis

Analysis is on by default:
- After a task ends and a pause passes (`analyzer.idleSeconds`, 90 s), the server makes a separate model call without tools and without writing to the chat history.
- It uses the session model or the model from `opencode.model`.
- The sanitized digest goes through the shared analyzer and validation, and all changes are sent to review.
- A new request cancels the wait and the outdated analysis.
- The queue, deduplication state and daily limit counters are kept on disk. After a restart, processing continues once the server loads the project.
- Trivial tasks and tasks without request text are skipped.
- After an error, analysis is retried 15 minutes later, with at most three attempts in total.

To turn analysis off, run `/archivist analysis disable` or set `opencode.enabled: false`. Then no new digest is collected and analysis does not run. The agent still gets core and can search the knowledge with `recall`, but the selection of rules for the task's files is no longer updated, and in new sessions it is not injected.

## Settings

In `.archivist/config.json`:

```json
{
  "opencode": {
    "enabled": true,
    "model": "",
    "timeoutSeconds": 120,
    "maxCallsPerDay": 20
  }
}
```

| Key | Default | Meaning |
|---|---|---|
| `opencode.enabled` | `true` | collect the digest and run background analysis; also changed with `analysis enable` / `disable` |
| `opencode.model` | `""` | analysis model in the `provider/model` format; an empty value means the model of the current session |
| `opencode.timeoutSeconds` | `120` | how long to wait for analysis |
| `opencode.maxCallsPerDay` | `20` | maximum analysis attempts per day, including retries |

OpenCode analyzes the digest and sends all changes to review. The `analyzer.reflect`, `analyzer.curateModel`, `apply.auto*` and `review.promoteOnRepeat` keys do not affect analysis. Here `apply.auto*` applies only to the commands that `/archivist init` records. The pause is set with `analyzer.idleSeconds`, and the daily token budget with `analyzer.maxTokensPerDay`.

The 2.2.5 generation API returns only text, so token usage is estimated from the length of the request and the reply. The adapter does not get the exact token count or the monetary cost. How the budget is counted is described on the [Settings](configuration.md#analysis-budget) page.

Claude Code's settings for rate-limit windows and reports do not apply to OpenCode. The `memory.*` keys work on all platforms; see [External memory](memory.md#project-settings).

## What is stored and what goes to the model

- Sanitized requests and replies, tool targets, short errors and metrics are stored in `.archivist/.local/opencode/`, which is automatically excluded from git.
- For analysis, the digest and relevant knowledge are passed to the model through the OpenCode provider. Calls use the provider's limits or are billed at its rates.
- The panel reads the current project's data through the OpenCode server and does not call the model.

## Limitations

- The OpenCode GUI API is experimental; testing targets version 2.2.5.
- Token usage is an estimate based on text length; only the number of calls is strictly limited.
- There are no `log` or `baseline` commands, and there is no baseline comparison.

## Uninstall

From the project directory, run:

```bash
node /absolute/path/to/plugin-opencode/bin/archivist uninstall
```

Then remove the main package and the `ui/` entry, if there is one, from the OpenCode settings. If you installed a copy, delete the copy's directory too.

`uninstall` removes the rules in `.archivist/opencode/rules/` and the procedures in `.opencode/skills/archivist-*/`. `--purge` also deletes the shared `.archivist/` knowledge base of all platforms. The complete removal steps are described in [Uninstalling from a project](cli.md#uninstalling-from-a-project).

---

[← All documentation](README.md)

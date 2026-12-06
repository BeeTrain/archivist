# Archivist for Antigravity

**English** · [Русский](../ru/antigravity.md) · [简体中文](../zh-CN/antigravity.md)

A native plugin for Google Antigravity: lifecycle hooks, skills and a panel built on MCP Apps. The panel opens in the right auxiliary pane, in the left sidebar and from the chat. The plugin shares the `.archivist/` knowledge base with the versions for Claude Code, Codex and OpenCode. Background analysis is off by default.

## Requirements

- Google Antigravity with support for custom plugins, hooks and MCP Apps.
- macOS or Linux. Hooks and the MCP server run through POSIX `sh`, so native Windows is not supported.
- Node.js ≥ 20. The wrappers look for `node` in `PATH` and also in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.nvm/current/bin`, `~/.volta/bin` and `~/.asdf/shims`. If `node` is not found, the hooks do nothing.
- For background analysis, an installed and signed-in `agy` CLI.

## Install and update

Antigravity loads the package from a local clone of the repository. The built files are already in the package, so no build is needed.

```bash
git clone https://github.com/BeeTrain/archivist.git
ln -s /absolute/path/to/archivist/plugin-antigravity ~/.gemini/config/plugins/archivist
```

Once the package is linked:
- the **Archivist** item appears in the menu of the right auxiliary pane (`aux_pane`) and in the left sidebar (`global`);
- the agent can open the panel with the `archivist_panel` MCP tool.

In the project where you want Archivist, invoke the `archivist-setup` skill or click "Инициализировать .archivist/" (Initialize .archivist/) in the panel. This:
- creates `.archivist/`;
- reads the project's commands;
- runs `doctor` (the skill only: the panel button does not run diagnostics);
- registers the project in the panel's list.

To update, pull the new version into the clone (`git pull`). The symlink points to the clone, so the plugin files update in place.

## How it works in Antigravity

- Hooks: `SessionStart` (15 s timeout), `PreInvocation` (10 s), `PostToolUse` (10 s) and `Stop` (15 s). All of them run `bin/run-hook.sh`.
- If the ledger has entries, `SessionStart` rebuilds `.archivist/antigravity/rules/` and injects `core.md` into the session through `injectSteps`.
- If you allowed saving knowledge to the agent's memory and something is waiting to be carried, `SessionStart` adds one line `Archivist memory: …` after `core.md`; see [External memory](memory.md).
- Entries tied to paths are available through the `archivist-recall` skill: there is no automatic loading by glob.
- `PreInvocation`, `PostToolUse` and `Stop` collect sanitized metadata into `.archivist/.local/antigravity/`. With analysis on, the task digest is written there too. At `Stop`, only a short fragment of the agent's last reply is taken from the end of the transcript.
- Every hook event registers the project in the panel's list. The list is kept in `~/.gemini/antigravity/archivist-state.json`; the path can be changed with the `ARCHIVIST_ANTIGRAVITY_STATE` variable.
- The plugin ships instructions for the agent (`rules/AGENTS.md`):
  - before broad exploration, check `.archivist/` and search with `archivist-recall`;
  - do not edit the ledger or generated files by hand; change them through the CLI or the panel instead;
  - to browse, open the panel with the `archivist_panel` tool.

## Commands and skills

Ask the agent to invoke a skill by name:

| Skill | What it does |
|---|---|
| `archivist-setup` | project preparation, recording commands, `doctor` and registering the project for the panel |
| `archivist-panel` | opens the live panel in the right auxiliary pane of Antigravity |
| `archivist-recall` | search for knowledge before exploring the project; after the ledger, the agent searches for the same words in the connected memory |
| `archivist-remember` | save an exact command or a non-obvious gotcha |
| `archivist-decide` | record an agreed decision as an ADR |
| `archivist-triage` | check and process proposals; get the user's approval for decisions and removals |
| `archivist-memory` | carry entries to the memory connected to the agent; `retry` takes the deferred ones, `clear` removes what was saved |
| `archivist-collection` | check hook delivery and the background analysis state |

The Antigravity package has its own commands. Only the CLI of this package understands `collection`, `analysis` and `register`; `plugin/bin/archivist --target antigravity` does not. `panel` is also in the shared CLI, but the package CLI registers the project as well:

| Command | What it does |
|---|---|
| `node <plugin-root>/bin/archivist collection [--root <project>]` | summary of delivered hook events and the collection state |
| `node <plugin-root>/bin/archivist analysis [status\|enable\|disable\|run] [--root <project>]` | shows the state of analysis, enables or disables it, or makes a single pass over the analysis queue |
| `node <plugin-root>/bin/archivist register [--root <project>]` | register the project directory in the panel's list |
| `node <plugin-root>/bin/archivist panel [--root <project>]` | a standalone local web panel in the browser; it also registers the project |

Here `<plugin-root>` is the path to `plugin-antigravity/` in the repository clone. The other CLI commands work the same as on all platforms; see [Shared CLI](cli.md).

## Interface

The panel is the MCP App `ui://archivist/panel.html`. It adapts to the light and dark themes of Antigravity and opens:
- from the menu of the right auxiliary pane (`aux_pane`);
- from the left sidebar (`global`);
- with the `archivist_panel` tool or the `archivist-panel` skill.

What it has:

- **Header:**
  - a project picker;
  - "+ Проект" (+ Project) — add a project folder by absolute path;
  - "↻" — refresh the data.
- **Analysis:** "Вкл. анализ" (Enable analysis) and "Выкл. анализ" (Disable analysis). While analysis is on, the "Запустить" (Run) button is visible: it checks the analysis queue.
- **"Инициализировать .archivist/"** (Initialize .archivist/) — for a project without a knowledge base.
- **"Записи" (Entries) tab:**
  - search by titles, text and paths;
  - the "Все" (All), "Команды" (Commands), "Ловушки" (Gotchas), "Решения" (Decisions) and "Процедуры" (Procedures) filters;
  - "+ Запись" (+ Entry) — a form for a new entry: type, title, content, reason (required for a decision) and paths;
  - "Убрать" (Remove) — deprecate an entry, giving a reason.
- **"Ревью" (Review) tab:** "Принять" (Accept) and "Отклонить" (Reject) for each proposal. What needs a human decision is marked "Решение человека" (Human decision). Accepting is protected by a fingerprint: a proposal that has changed since it was shown will not be applied.
- **"Отчёты" (Reports) tab:** choosing and viewing reports.
- **"Консоль" (Console) tab:**
  - counters for sessions, hook events, model calls and stale entries;
  - the "Перегенерировать правила (render)" (Regenerate rules) and "Проверить базу (lint)" (Check the knowledge base) buttons;
  - a cheat sheet of console commands.

The panel refreshes every 4 seconds. Its MCP server polls up to five registered projects every 5 seconds. Refreshing the interface does not call the model.

You cannot edit existing entries in the panel: you can only add a new one or deprecate one. The interface is in Russian only for now.

## Background analysis

Analysis is off by default. You can turn it on with the "Вкл. анализ" (Enable analysis) button in the panel or from the project directory:

```bash
node /absolute/path/to/archivist/plugin-antigravity/bin/archivist analysis enable
node /absolute/path/to/archivist/plugin-antigravity/bin/archivist analysis status
```

How analysis works:
- Once it is enabled, a separate `agy` CLI process processes the sanitized digest, and all changes are sent to review. The process is started like this:

  ```
  agy --output-format json --disable-slash-commands --print-timeout <N>s --json-schema <schema> [--model <model>] -p <prompt>
  ```
- The queue worker starts on `Stop` and `SessionStart`. The plugin's MCP server also starts it every 5 seconds for the projects in the panel's list, five at most.
- A new message pushes the wait back and cancels outdated analysis.
- The queue and daily limit counters are kept on disk.
- After an error, analysis is retried 15 minutes later, with at most three attempts in total.
- `analysis run` makes one pass over the queue.

`agy` is looked up in this order:

1. `antigravity.cliPath` from the settings;
2. the `ARCHIVIST_AGY_BIN` environment variable;
3. `/Applications/Gemini.app/Contents/Helpers/agy`, `/Applications/Antigravity.app/Contents/Helpers/agy`, `/opt/homebrew/bin/agy`, `/usr/local/bin/agy`;
4. `agy` in `PATH`.

If `agy` requires a sign-in, analysis reports it. Sign in to `agy` and run analysis again.

## Settings

| Key | Default | Meaning |
|---|---|---|
| `antigravity.enabled` | `false` | enable background analysis in the project; also changed with `analysis enable` / `disable` or in the panel |
| `antigravity.model` | `""` | model for the `agy` CLI run; an empty value means the CLI's default model |
| `antigravity.cliPath` | `""` | explicit path to `agy`; if empty, `agy` is looked up as described above |
| `antigravity.timeoutSeconds` | `120` | how long to wait for the `agy` CLI's reply |
| `antigravity.maxCallsPerDay` | `20` | maximum analysis attempts per day, including retries |

Antigravity always analyzes the digest and sends all changes to review. The `analyzer.reflect`, `analyzer.curateModel`, `apply.auto*` and `review.promoteOnRepeat` keys do not affect analysis. Here `apply.auto*` applies only to the commands that project initialization records. The pause is set with `analyzer.idleSeconds`, and the daily token budget with `analyzer.maxTokensPerDay`. How the budget is counted is described on the [Settings](configuration.md#analysis-budget) page.

Claude Code's settings for rate-limit windows and reports do not apply to Antigravity. The `memory.*` keys work on all platforms; see [External memory](memory.md#project-settings).

## What is stored and what goes to the model

- Without analysis, only event metadata is saved in the project, and the ids in it are hashed.
- The local registry `~/.gemini/antigravity/archivist-state.json` stores up to 30 projects and up to 200 hashed conversation-to-project mappings. With `"enabled": false`, hooks update only project information.
- With analysis, the sanitized digest stays in `.archivist/.local/antigravity/` and is passed to the `agy` CLI process together with relevant knowledge. Calls use the limits of the signed-in `agy` CLI.
- The panel works locally through the plugin's MCP server. Showing and refreshing data does not call the model. With analysis on, the same server runs analysis for queued tasks, as does the "Запустить" (Run) button.

## Limitations

- macOS and Linux only. Some of the built-in lookup paths for `node` and `agy` exist only on macOS. If `agy` is not found on Linux, set its path in `antigravity.cliPath`.
- Entries tied to paths are not loaded automatically: the agent finds them through `archivist-recall`.
- There is no session comparison with the baseline.

## Uninstall

```bash
node /absolute/path/to/archivist/plugin-antigravity/bin/archivist uninstall
```

Then disable the plugin in Customizations and delete the `~/.gemini/config/plugins/archivist` symlink.

What `uninstall` removes:
- Without flags, it removes the rules in `.archivist/antigravity/rules/` and the procedures in `.agents/skills/archivist-*/`.
- The `.agents/skills/` directory is shared with Codex. If the project also uses Codex, its procedures will be missing until Codex's next session starts.
- `--purge` also deletes the shared `.archivist/` knowledge base of all platforms.
- The panel's project list in `~/.gemini/antigravity/archivist-state.json` stays.

The complete removal steps are described in [Uninstalling from a project](cli.md#uninstalling-from-a-project).

---

[← All documentation](README.md)

# Archivist for Codex

**English** · [Русский](../ru/codex.md) · [简体中文](../zh-CN/codex.md)

The `plugin-codex/` package uses the `.codex-plugin/plugin.json` format and comes with skills and command hooks. It supports:
- saving knowledge manually;
- collecting task metadata;
- background analysis through the installed Codex CLI.

Analysis is enabled separately for each project and is off by default. No separate API key is required.

## Requirements

- Codex with support for plugins and command hooks.
- Node.js ≥ 20 in the Codex runtime environment: hooks run `node "${PLUGIN_ROOT}/bin/archivist" hook`.
- For background analysis, an installed and signed-in Codex CLI, available as `codex` in `PATH`.

## Install and update

```bash
codex plugin marketplace add BeeTrain/archivist
codex plugin marketplace upgrade archivist
codex plugin add archivist-codex@archivist
```

The marketplace file `.agents/plugins/marketplace.json` points to the `plugin-codex/` package from a release tag, so no build is needed at install time. To update, run the last two commands again.

After installing:

1. Enable the plugin, review its hooks and trust them in the Codex settings.
2. Invoke the `setup` skill in the project where you want Archivist. It creates `.archivist/`, records the project's commands and runs diagnostics.
3. Start a new chat and give the agent a small task, so that it calls a few tools and finishes the turn.
4. Invoke the `collection` skill to check event delivery.

You can save knowledge right away with `remember` and `decide`. Background analysis is enabled separately; see [Background analysis](#background-analysis).

Platform documentation: [packaging and local marketplaces](https://developers.openai.com/plugins/build/plugins), [hooks and trust](https://learn.chatgpt.com/docs/hooks).

## How it works in Codex

- Hooks: `SessionStart`, `UserPromptSubmit`, `PostToolUse`, `Stop`, `Interrupt`, `SessionEnd`.
- At `SessionStart`, the plugin rebuilds the views and passes a short core context to the agent.
- If you allowed saving knowledge to the agent's memory and something is waiting to be carried, `SessionStart` adds one line `Archivist memory: …` after core; see [External memory](memory.md).
- Entries tied to paths are available through the `recall` skill. Their glob frontmatter is stored as metadata; Codex has no automatic loading by glob.
- Codex views live in `.archivist/codex/rules/`, and procedures in `.agents/skills/archivist-*/`. That directory is shared with Antigravity. Claude Code views are updated by its own adapter, and Codex does not delete them.
- Without analysis, hooks save only event metadata. With analysis on, they also save a limited digest: requests, final replies, tool targets and short errors. Codex transcripts are not read.
- Hooks work in any repository where the plugin is enabled, even without `setup`:
  - they create `.archivist/` with event metadata;
  - `SessionStart` writes `INDEX.md` and `core.md`.

  To turn Archivist off in a repository, set `"enabled": false` in `.archivist/config.json`.

## Commands and skills

Ask the agent to invoke a skill by name:

| Skill | What it does |
|---|---|
| `setup` | project preparation and diagnostics |
| `panel` | a live panel with entries, search, the review queue and the analysis state |
| `recall` | search for knowledge before exploring the project; after the ledger, the agent searches for the same words in the connected memory |
| `remember` | save a command or gotcha |
| `decide` | record a decision as an ADR |
| `triage` | check and process proposals; get the user's approval for decisions and removals |
| `memory` | carry entries to the memory connected to the agent; `retry` takes the deferred ones, `clear` removes what was saved |
| `collection` | check event collection and analysis, save knowledge from the current chat |

`/archivist …` commands are not registered in the Codex chat: operations on the knowledge base go through skills and the CLI. The Codex package has its own commands:

| Command | What it does |
|---|---|
| `node <plugin-root>/bin/archivist collection` | summary of delivered events and the collection state |
| `node <plugin-root>/bin/archivist analysis [status\|enable\|disable\|run]` | shows the state of analysis, enables or disables it, or processes the analysis queue, respecting the pause and budgets |
| `node <plugin-root>/bin/archivist panel [--root <project>]` | local panel; the process must be left running |

- `collection` and `analysis` work with the project in the current directory, so run them from the project directory. They do not support the `--root` flag: `analysis --root` fails with an error, while after an action (`analysis enable --root`) and in `collection` the flag is silently ignored.
- The other CLI commands (`init`, `doctor`, `recall`, `review`, `apply` and others) work the same as on every platform and accept `--root`. They are listed in [Shared CLI](cli.md).

`<plugin-root>` is the directory of the installed `plugin-codex/` package. Where it lives depends on Codex. Archivist skills find it themselves, so the easiest way is to ask the agent to run the commands.

## Interface

Ask the agent: "Open the Archivist panel", or invoke the `panel` skill. It starts a local process and opens the panel in a built-in Codex tab or, if there is none, gives an address for the browser.

The panel shows:
- the number of active entries;
- the review queue;
- browsing and search;
- the analysis state.

Clicking a counter switches the list, and the search field filters it. The data refreshes every three seconds.

The panel only displays data: apply and reject proposals with the `triage` skill in the chat or with the CLI commands `apply` and `skip`. Its interface is in Russian only for now.

Starting it manually:

```bash
node /absolute/path/to/plugin-codex/bin/archivist panel --root /path/to/project
```

Open the printed address and leave the process running. When the process stops, the panel stops updating and the interface reports that the connection was lost. To end a manual run, press Ctrl+C.

The server listens only on a local address, and the panel address contains a random access token. The panel does not change the knowledge base. Do not commit the address with the token.

## Background analysis

From the project folder, run:

```bash
node /absolute/path/to/plugin-codex/bin/archivist analysis enable
node /absolute/path/to/plugin-codex/bin/archivist analysis status
```

How analysis works:
- After a turn ends and 90 seconds of silence pass (`analyzer.idleSeconds`), a separate Codex process starts.
- A new message postpones analysis: a call already in progress is canceled, and an outdated result is discarded.
- The digest is built from the `prompt` and `last_assistant_message` fields and the tool metadata that hooks pass. Transcripts are not read.
- If there is no request text, the task is marked as lacking context, and the model is not called.

All knowledge changes go to review, including updates and confirmations of existing entries. Auto-apply and promotion on repeat are off. The panel shows the analysis state and the number of proposals.

The child run is isolated. It is `codex exec` with these conditions:
- the working folder is temporary, and the access mode is read-only;
- user configuration, hooks, plugins, commands, search and connected apps are disabled;
- the prompt is passed through stdin;
- the output is checked against a schema, and a result with tool calls is rejected.

Calls use the Codex account's limits. If the sign-in is unavailable, analysis fails with an error. There is no fallback to a separate paid API.

The queue and the daily call counter are kept in `.archivist/.local/codex/`:
- processes of the same project use a lock with a heartbeat;
- a failed call is retried after 15 minutes, with at most three attempts;
- the account's remaining rate-limit windows are not known in advance, so service errors are handled as call errors.

`analysis disable` turns off further analysis and keeps the queue and the recorded context.

`analysis run` starts the queue worker manually, in the current terminal:
- It respects the pause and the budgets.
- It does not exit while the queue has scheduled tasks, including retries postponed by 15 minutes. So the command can run for a long time.
- If analysis is off or another process is already working on the queue, the command exits immediately.

You usually do not need to run it: the worker starts on its own at `SessionStart`, when a turn ends or is interrupted, and when the session ends.

## Settings

In `.archivist/config.json`:

```json
{
  "codex": {
    "enabled": true,
    "model": "",
    "timeoutSeconds": 120,
    "maxCallsPerDay": 20
  }
}
```

| Key | Default | Meaning |
|---|---|---|
| `codex.enabled` | `false` | enable background analysis in the project; also changed with `analysis enable` / `disable` |
| `codex.model` | `""` | model for the separate Codex CLI run; an empty value means the CLI's default model |
| `codex.timeoutSeconds` | `120` | how long to wait for the CLI's reply |
| `codex.maxCallsPerDay` | `20` | maximum analysis attempts per day, including retries |

Codex always analyzes the digest and sends the results to review. The `analyzer.reflect`, `analyzer.curateModel`, `apply.auto*` and `review.promoteOnRepeat` keys do not affect analysis. Here `apply.auto*` applies only to the commands that `init` records. Claude Code's settings for rate-limit windows, external memory and reports do not apply to Codex.

The pause is set with `analyzer.idleSeconds`, and the daily token budget with `analyzer.maxTokensPerDay`. How the budget is counted is described on the [Settings](configuration.md#analysis-budget) page.

## What is stored and what goes to the model

The shared source of truth is `.archivist/ledger.jsonl`. ADRs and the review queue are compatible with Claude Code.

Events are saved as separate files in `.archivist/.local/codex/events/<hash-session>/`:
- The directory is automatically added to the local gitignore.
- Session, turn and call ids are hashed.
- A tool event delivered again with the same `tool_use_id` does not create a duplicate.

What is saved:
- **Always:** the time, event type, tool name, payload field names and relative paths from `apply_patch` headers, with `privacy.excludePaths` applied. With analysis off, the texts of prompts, replies, commands, patches and results are not saved, and neither are transcripts.
- **With analysis on**, a limited digest is saved in `tasks/`: requests, final replies, tool targets and short command errors. Patches and full tool results are not saved. Before writing, secrets are masked and lines with excluded paths are dropped.

Diagnostic events stay on the machine. With analysis explicitly enabled, the sanitized digest and relevant entries are passed to the model through Codex. There is no file rotation yet, so keep an eye on the directory size. Before sending collected events to help investigate a problem, check them for private data.

## Limitations

- The package validator checks structure and paths but does not replace loading the plugin in the Codex client. The live installation and real payloads of the installed version have to be checked when you install it.
- The payload format can differ between clients. How complete the digest is depends on the fields that hooks pass. Subagent results and the contents of nested tool calls are not reconstructed automatically.
- Codex has no session comparison with the baseline.
- The panel only displays data; proposals are processed through `triage`.

## Uninstall

```bash
node /absolute/path/to/plugin-codex/bin/archivist uninstall
```

Then disable or remove the plugin in the Codex settings.

What `uninstall` removes:
- Without flags, it removes the generated Codex views: rules in `.archivist/codex/rules/` and procedures in `.agents/skills/archivist-*/`.
- The `.agents/skills/` directory is shared with Antigravity. If the project also uses Antigravity, its procedures will be missing until Antigravity's next session starts.
- `--purge` also deletes the shared `.archivist/` knowledge base: the ledger, settings, ADRs and local data of all platforms. Use it only if you want to delete the project's knowledge completely.

The complete removal steps are described in [Uninstalling from a project](cli.md#uninstalling-from-a-project).

---

[← All documentation](README.md)

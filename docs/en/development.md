# Development

**English** · [Русский](../ru/development.md) · [简体中文](../zh-CN/development.md)

This page covers how to build Archivist from source, how to check changes and how the repository is organized. A regular installation needs none of this: the built files are in git, and the packages can be installed without building them.

## Building

You need Node.js ≥ 20; building the OpenCode GUI needs 20.19+ or ≥ 22.12.

```bash
npm ci
npm run build
```

The build updates these files:

| Files | What they are |
|---|---|
| `plugin/hooks/register.js` | the Claude Code mod |
| `plugin/bin/archivist` | the shared CLI |
| `plugin-codex/bin/archivist` | the Codex CLI and hooks |
| `plugin-opencode/index.js`, `plugin-opencode/bin/archivist`, `plugin-opencode/ui/gui-experimental.cjs` | the OpenCode server, CLI and interface |
| `plugin-antigravity/bin/archivist`, `plugin-antigravity/bin/archivist-mcp`, `plugin-antigravity/ui/panel.html` | the CLI and hooks, the MCP server and the self-contained MCP App HTML for Antigravity |

The built files are committed together with the sources, and CI checks that they are up to date.

## Running from a working copy

- **Claude Code:**

  ```bash
  claude --plugin-dir ./plugin
  ```

  In the desktop app, the path to `plugin/` is passed through the `CLAUDE_CODE_PLUGIN_DIRS` variable.
- **Codex.** The package is in `plugin-codex/`, and the marketplace catalog in `.agents/plugins/marketplace.json`. Before installing it, run `npm run validate:codex`. Codex loads the installed package from its cache. So the build updates neither the Codex profile nor the installed copy, and source changes do not reach the published installation.
- **OpenCode.** The repository already has `opencode.jsonc` with the path to `plugin-opencode/`: opening this project loads the built package. Before using it, run `npm run validate:opencode`. The Desktop interface is set up separately, as described on the [OpenCode](opencode.md) page. If the package was copied into another project, update that copy too after the build.
- **Antigravity.** The package is in `plugin-antigravity/`. Before linking it, run `npm run validate:antigravity`. If the package is linked with a symlink, a rebuild updates the plugin files in place.

## Checks

```bash
npm run check
```

`check` first type-checks four configurations:
- with Node, for the CLI and server-side adapters;
- in the Claude Code mod environment without Node, against the `types/claude-code/` types;
- for the OpenCode GUI, with Solid and DOM;
- for the client-side MCP App UI of Antigravity.

Then come the tests (vitest) and the build of all packages, including the visual part of OpenCode and the Antigravity MCP App.

Package validation:

```bash
npm run validate
npm run validate:codex
npm run validate:opencode
npm run validate:antigravity
```

| Command | What it checks |
|---|---|
| `validate` | the Claude Code plugin |
| `validate:codex` | the structure of the Codex package and the paths of its hooks and skills |
| `validate:opencode` | the server and visual parts of OpenCode, the helper interface package, the CLI and skills |
| `validate:antigravity` | the Antigravity manifest, hooks, CLI, MCP server, self-contained MCP App HTML and skills |

The validator checks structure and paths but does not replace loading the plugin in the client. After installation, live event delivery in Codex and Antigravity is checked with `collection`, and analysis in Codex, OpenCode and Antigravity with `analysis status` and the panels.

## Tests and evals

The Claude Code eval cases are in `plugin/evals/`:

- a gotcha is recorded and tied to paths;
- a decision becomes an ADR;
- personal and temporary things are not recorded;
- a secret does not get into files.

Runs use your subscription's limits, and `claude` must be logged in. Skills call the CLI through Bash, so Bash has to be allowed:

```bash
claude plugin eval plugin --allow-tools Bash
```

Evals do not cover the background analysis of the mod: runs go through `claude -p`, while analysis is started by a timer after idle time. Background analysis is tested live through `/archivist log` and `/archivist stats`.

What the adapter tests cover:

- **Codex:** event normalization, content exclusion, deduplication, view isolation, the queue and the analysis call. The payload format can differ between clients, so the live installation and real payloads are checked when the plugin is installed.
- **OpenCode:**
  - context collection and filtering;
  - the queue, budgets and the cancellation of outdated analysis;
  - project and view isolation;
  - panel data and protection against applying a changed proposal.

  Loading in OpenCode 2.2.5, the full analysis cycle with a local test model and the panel display in Desktop were verified separately.
- **Antigravity:**
  - safe metadata collection, deduplication and `injectSteps` on `SessionStart`;
  - view isolation;
  - parsing `agy` CLI replies and the background analysis queue;
  - the full cycle of the UI panel API, including fingerprint protection;
  - the built CLI.

## CI

`.github/workflows/ci.yml`:
- runs the type check, the tests and the build;
- verifies that the built files in `plugin/`, `plugin-codex/`, `plugin-opencode/` and `plugin-antigravity/` are up to date;
- validates the Codex, OpenCode and Antigravity packages, the Claude Code plugin and its marketplace.

## Structure

```
src/core/                 data model, ledger, validation, rendering, the agent-memory books — shared TS for all platforms
src/analyzer/             signals, digest, prompts, model reply parsing, pipeline, report
src/adapters/claude/mod/register.ts
                          Claude Code mod: events → activity log → analysis → report
src/adapters/codex/       Codex hooks, event collection, queue and analysis through Codex CLI
src/adapters/opencode/    V2 plugin: events, context, analysis, panel data and GUI
src/adapters/antigravity/ Antigravity hooks, project registry, queue and analysis through agy CLI,
                          MCP App server and UI
src/cli/                  Node CLI
plugin/                   Claude Code package (manifest, hooks.json, register.js, bin/, skills/)
plugin-codex/             Codex package (manifest, hooks.json, bin/, skills/)
plugin-opencode/          OpenCode 2.2.5 package (package.json, index.js, bin/, skills/, ui/)
plugin-antigravity/       Antigravity package (plugin.json, mcp_config.json, hooks.json, rules/,
                          bin/, ui/, skills/)
.claude-plugin/marketplace.json   Claude Code marketplace catalog
.agents/plugins/marketplace.json  Codex marketplace catalog
scripts/                  build and package validators
test/                     vitest tests, including the documentation check
types/claude-code/        types of the Claude Code mod environment
docs/                     documentation in three languages and internal notes
spikes/                   stage 0 research code
```

## Constraints of the Claude Code mod environment

They matter when you edit `register.ts`:

- the mod has no Node; all I/O goes through `$`;
- `$` can be passed only to top-level functions of this file;
- the event name in `on()` must be a literal;
- mod command names do not get the plugin prefix;
- reloading the mod resets timers.

More about the mod environment is in [docs/spikes.md](../spikes.md) (in Russian).

## Documentation and translations

- The documentation lives in `docs/ru/`, `docs/en/` and `docs/zh-CN/`, and the front pages in `README.md`, `README.en.md` and `README.zh-CN.md`. The Russian text is the source; the English and Chinese texts are translations.
- A documentation change updates all three languages in one PR. `npm test` checks links and anchors and that the translations have the same set of pages and the same heading structure.
- Code, commands, paths, keys and JSON are byte-identical in all languages.
- The panel interfaces are in Russian only for now. The English and Chinese texts quote a label in Russian and give its translation in parentheses.
- Chinese text is written in Simplified characters. A space goes between Chinese characters and Latin script, and the text uses full-width punctuation. In ASCII diagrams, Chinese characters appear only to the right of the boxes, because their double width breaks the alignment.

Glossary:

| Russian | English | Simplified Chinese |
|---|---|---|
| запись | entry | 条目 |
| журнал | ledger | 账本 |
| команда | command | 命令 |
| ловушка | gotcha | 陷阱 |
| решение | decision | 决策 |
| процедура | procedure | 流程 |
| предложение | proposal | 提议 |
| очередь ревью | review queue | 审核队列 |
| фоновый анализ | background analysis | 后台分析 |
| дайджест | digest | 摘要 |
| представления | views | 视图 |
| правила | rules | 规则 |
| навык | skill | 技能 |
| вывести из правил | deprecate | 弃用 |
| доказательство | evidence | 证据 |
| устаревшая (stale) | stale | 失效 |
| внешняя память | external memory | 外部记忆 |
| согласие | consent | 同意 |
| метка | mark | 标记 |
| порция | batch | 批次 |
| база знаний | knowledge base | 知识库 |
| панель | panel | 面板 |
| сбор событий | event collection | 事件采集 |
| секрет | secret | 敏感信息 |

## Internal notes

These files describe the development history, not usage. They are in Russian only:

- [PLAN.md](../../PLAN.md) — a survey of existing solutions and the implementation plan;
- [docs/spikes.md](../spikes.md) — how the Claude Code mod environment works;
- [docs/codex-plan.md](../codex-plan.md) — the Codex adapter plan;
- [docs/superpowers/](../superpowers/) — specs and plans for individual stages;
- [CHANGELOG.md](../../CHANGELOG.md) — version history.

---

[← All documentation](README.md)

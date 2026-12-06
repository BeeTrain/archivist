# 开发

[English](../en/development.md) · [Русский](../ru/development.md) · **简体中文**

本页介绍如何从源码构建 Archivist、如何检查改动，以及仓库的组织结构。常规安装不需要这些：构建产物已经存放在 git 中，各个包无需构建即可接入。

## 构建

需要 Node.js ≥ 20。构建 OpenCode 的 GUI 需要 20.19+ 或 ≥ 22.12。

```bash
npm ci
npm run build
```

构建会更新以下文件：

| 文件 | 说明 |
|---|---|
| `plugin/hooks/register.js` | Claude Code 的 mod |
| `plugin/bin/archivist` | 通用 CLI |
| `plugin-codex/bin/archivist` | Codex 的 CLI 和 hooks |
| `plugin-opencode/index.js`, `plugin-opencode/bin/archivist`, `plugin-opencode/ui/gui-experimental.cjs` | OpenCode 的服务端、CLI 和界面 |
| `plugin-antigravity/bin/archivist`, `plugin-antigravity/bin/archivist-mcp`, `plugin-antigravity/ui/panel.html` | Antigravity 的 CLI 和 hooks、MCP 服务器，以及自包含的 HTML MCP App |

构建产物与源码一起提交，CI 会检查它们是否为最新。

## 从工作副本运行

- **Claude Code**：

  ```bash
  claude --plugin-dir ./plugin
  ```

  在桌面应用中，`plugin/` 的路径通过变量 `CLAUDE_CODE_PLUGIN_DIRS` 传入。
- **Codex**：包位于 `plugin-codex/`，插件市场目录位于 `.agents/plugins/marketplace.json`。接入前请执行 `npm run validate:codex`。Codex 从自己的缓存中加载已安装的包。因此，构建既不会更新 Codex 的 profile，也不会更新已安装的副本，源码的改动也不会进入按已发布版本安装的副本。
- **OpenCode**：仓库中已经有指向 `plugin-opencode/` 的 `opencode.jsonc`，打开这个项目时会加载构建好的包。接入前请执行 `npm run validate:opencode`。Desktop 界面需要单独接入，见 [OpenCode](opencode.md) 页面。如果包被复制到了其他项目，构建后也要更新那份副本。
- **Antigravity**：包位于 `plugin-antigravity/`。接入前请执行 `npm run validate:antigravity`。如果包是通过符号链接接入的，重新构建会就地更新插件文件。

## 检查

```bash
npm run check
```

`check` 先在四种配置下进行类型检查：
- 带 Node：用于 CLI 和服务端适配器；
- 在没有 Node 的 Claude Code mod 环境中：依据 `types/claude-code/` 中的类型；
- 针对 OpenCode 的 GUI：带 Solid 和 DOM；
- 针对 Antigravity 的客户端 MCP App UI。

接着运行测试（vitest），并构建所有包，包括 OpenCode 的界面部分和 Antigravity 的 MCP App。

包校验：

```bash
npm run validate
npm run validate:codex
npm run validate:opencode
npm run validate:antigravity
```

| 命令 | 检查内容 |
|---|---|
| `validate` | Claude Code 插件 |
| `validate:codex` | Codex 包的结构及其 hooks 和 skills 的路径 |
| `validate:opencode` | OpenCode 的服务端和界面部分、界面辅助包、CLI 和 skills |
| `validate:antigravity` | Antigravity 的清单、hooks、CLI、MCP 服务器、自包含的 HTML MCP App 和 skills |

校验器检查结构和路径，但不能代替客户端实际加载插件。安装后，Codex 和 Antigravity 的实际事件投递通过 `collection` 检查，Codex、OpenCode 和 Antigravity 的分析则通过 `analysis status` 和面板检查。

## 测试与 evals

Claude Code 的 eval 用例位于 `plugin/evals/`：

- 陷阱被记录并绑定到路径；
- 决策成为 ADR；
- 个人的和临时的内容不被记录；
- 敏感信息不会进入文件。

运行这些用例会消耗你的订阅额度，并且 `claude` 必须已登录。Skills 通过 Bash 调用 CLI，因此需要允许 Bash：

```bash
claude plugin eval plugin --allow-tools Bash
```

eval 不覆盖 mod 的后台分析：用例在 `claude -p` 中运行，而分析是在空闲后由定时器触发的。后台分析要通过 `/archivist log` 和 `/archivist stats` 实际检验。

适配器测试覆盖的内容：

- **Codex**：事件规范化、内容排除、去重、视图隔离、队列和分析调用。不同客户端的 payload 格式可能不同，因此实际安装和真实 payload 要在接入时检查。
- **OpenCode**：
  - 上下文的采集和过滤；
  - 队列、取消过时的分析以及预算；
  - 项目和视图的隔离；
  - 面板数据，以及防止应用已发生变化的提议。

  还单独验证了在 OpenCode 2.2.5 中的加载、使用本地测试模型的完整分析过程，以及面板在 Desktop 中的显示。
- **Antigravity**：
  - 元数据的安全采集、去重以及 `SessionStart` 时的 `injectSteps`；
  - 视图隔离；
  - `agy` CLI 响应的解析和后台分析队列；
  - UI 面板 API 的整个过程，包括基于 fingerprint 的保护；
  - 构建好的 CLI。

## CI

`.github/workflows/ci.yml`：
- 检查类型，运行测试和构建；
- 核对 `plugin/`、`plugin-codex/`、`plugin-opencode/` 和 `plugin-antigravity/` 中的构建产物是否为最新；
- 校验 Codex、OpenCode 和 Antigravity 的包、Claude Code 插件及其插件市场。

## 仓库结构

```
src/core/                 数据模型、账本、校验、渲染、智能体的记忆的记账：所有平台共用的 TS
src/analyzer/             信号、摘要、提示词、模型响应解析、流水线、报告
src/adapters/claude/mod/register.ts
                          Claude Code 的 mod：事件 → 过程日志 → 分析 → 报告
src/adapters/codex/       Codex 的 hooks、事件采集、队列，以及通过 Codex CLI 进行的分析
src/adapters/opencode/    V2 插件：事件、上下文、分析、面板数据和 GUI
src/adapters/antigravity/ Antigravity 的 hooks、项目列表、队列，以及通过 agy CLI 进行的分析，
                          MCP App 服务器和 UI
src/cli/                  基于 Node 的 CLI
plugin/                   Claude Code 包（清单、hooks.json、register.js、bin/、skills/）
plugin-codex/             Codex 包（清单、hooks.json、bin/、skills/）
plugin-opencode/          OpenCode 2.2.5 包（package.json、index.js、bin/、skills/、ui/）
plugin-antigravity/       Antigravity 包（plugin.json、mcp_config.json、hooks.json、rules/、
                          bin/、ui/、skills/）
.claude-plugin/marketplace.json   Claude Code 的插件市场目录
.agents/plugins/marketplace.json  Codex 的插件市场目录
scripts/                  构建脚本和包校验器
test/                     vitest 测试，包括文档检查
types/claude-code/        Claude Code mod 运行环境的类型
docs/                     三种语言的文档和内部笔记
spikes/                   阶段 0 的研究代码
```

## Claude Code mod 运行环境的限制

修改 `register.ts` 时，这些限制很重要：

- mod 中没有 Node，所有输入输出都通过 `$` 进行；
- `$` 只能传给该文件中的顶层函数；
- `on()` 中的事件名必须是字面量；
- mod 命令的名称不会带上插件前缀；
- mod 重新加载时，定时器会被重置。

关于 mod 运行环境的详细信息，见 [docs/spikes.md](../spikes.md)（俄语）。

## 文档与翻译

- 文档位于 `docs/ru/`、`docs/en/` 和 `docs/zh-CN/`，项目首页是 `README.md`、`README.en.md` 和 `README.zh-CN.md`。俄语文本为源文本，英语和中文为译文。
- 修改文档时，要在同一个 PR 中同时修改三种语言。`npm test` 会检查链接和锚点、各语言的页面集合是否一致，以及译文的标题结构是否一致。
- 代码、命令、路径、配置项和 JSON 在所有语言中逐字节一致。
- 面板界面目前只有俄语版。在英文和中文文本中，界面文字按俄语原样引用，并在括号中给出译文。
- 中文文本使用简体字。汉字与拉丁字母之间加空格，正文使用全角标点。在 ASCII 示意图中，汉字只出现在边框右侧，因为双倍字宽会破坏对齐。

术语表：

| 俄语 | 英语 | 简体中文 |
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

## 内部笔记

这些文件记录的是开发历史，而不是使用方法。它们只有俄语版本：

- [PLAN.md](../../PLAN.md)：对现有方案的调研和实现计划；
- [docs/spikes.md](../spikes.md)：Claude Code mod 运行环境的工作原理；
- [docs/codex-plan.md](../codex-plan.md)：Codex 适配器的计划；
- [docs/superpowers/](../superpowers/)：各个阶段的规格说明和计划；
- [CHANGELOG.md](../../CHANGELOG.md)：版本历史。

---

[← 全部文档](README.md)

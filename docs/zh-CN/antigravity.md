# 适用于 Antigravity 的 Archivist

[English](../en/antigravity.md) · [Русский](../ru/antigravity.md) · **简体中文**

适用于 Google Antigravity 的原生插件：lifecycle hooks、技能和基于 MCP Apps 的面板。面板可以在右侧辅助面板和左侧边栏中打开，也可以从聊天中打开。该插件与 Claude Code、Codex 和 OpenCode 版本共用同一个知识库 `.archivist/`。后台分析默认关闭。

## 环境要求

- 支持自定义插件、hooks 和 MCP Apps 的 Google Antigravity。
- macOS 或 Linux。Hooks 和 MCP 服务器通过 POSIX `sh` 运行，因此不支持原生 Windows。
- Node.js ≥ 20。包装脚本会在 `PATH` 中查找 `node`，也会在 `/opt/homebrew/bin`、`/usr/local/bin`、`~/.nvm/current/bin`、`~/.volta/bin` 和 `~/.asdf/shims` 中查找。如果找不到 `node`，hooks 什么也不做。
- 后台分析需要已安装并完成授权的 `agy` CLI。

## 安装与更新

Antigravity 从仓库的本地克隆加载插件包。构建产物已经包含在包中，因此无需构建。

```bash
git clone https://github.com/BeeTrain/archivist.git
ln -s /absolute/path/to/archivist/plugin-antigravity ~/.gemini/config/plugins/archivist
```

接入后：
- 右侧辅助面板（`aux_pane`）的菜单和左侧边栏（`global`）中会出现 **Archivist** 项；
- 智能体可以用 MCP 工具 `archivist_panel` 打开面板。

在目标项目中调用 `archivist-setup` 技能，或点击面板中的“Инициализировать .archivist/”（初始化 .archivist/）。这会：
- 创建 `.archivist/`；
- 读取项目命令；
- 运行 `doctor`（仅技能会这样做，面板按钮不运行诊断）；
- 把项目登记到面板的列表中。

更新时，拉取克隆的新版本（`git pull`）即可。符号链接指向克隆，因此插件文件会就地更新。

## Antigravity 中的工作方式

- Hooks：`SessionStart`（超时 15 秒）、`PreInvocation`（10 秒）、`PostToolUse`（10 秒）和 `Stop`（15 秒）。它们都会运行 `bin/run-hook.sh`。
- 如果账本中有条目，`SessionStart` 会重建 `.archivist/antigravity/rules/`，并通过 `injectSteps` 把 `core.md` 注入会话。
- 如果你已同意把知识保存到智能体的记忆中，并且有条目等待转存，`SessionStart` 会在 `core.md` 之后加一行 `Archivist memory: …`，见[外部记忆](memory.md)。
- 绑定到路径的条目可以通过 `archivist-recall` 技能获取：没有按 glob 自动加载的机制。
- `PreInvocation`、`PostToolUse` 和 `Stop` 把清理后的元数据采集到 `.archivist/.local/antigravity/` 中。启用分析时，任务摘要也写入那里。在 `Stop` 时，只从对话记录末尾截取智能体最后一条回复的简短片段。
- 每个 hooks 事件都会把项目登记到面板的列表中。列表保存在 `~/.gemini/antigravity/archivist-state.json`，路径可以通过变量 `ARCHIVIST_ANTIGRAVITY_STATE` 更改。
- 插件为智能体提供指令（`rules/AGENTS.md`）：
  - 在大范围探索之前，先查看 `.archivist/` 并通过 `archivist-recall` 搜索；
  - 不要手动修改账本和生成的文件，而是通过 CLI 或面板修改；
  - 需要查看时，用 `archivist_panel` 工具打开面板。

## 命令与技能

让智能体按名称调用技能：

| 技能 | 作用 |
|---|---|
| `archivist-setup` | 准备项目、记录命令、运行 `doctor`，并为面板登记项目 |
| `archivist-panel` | 在 Antigravity 的右侧辅助面板中打开实时面板 |
| `archivist-recall` | 在探索项目之前查找知识；查完账本后，智能体会用同样的词在连接的记忆中也搜索一遍 |
| `archivist-remember` | 保存准确的命令或不明显的陷阱 |
| `archivist-decide` | 以 ADR 形式记录已商定的决策 |
| `archivist-triage` | 检查并处理提议；决策和删除需与用户确认 |
| `archivist-memory` | 把条目转存到连接在智能体上的记忆中；`retry` 处理已推迟的条目，`clear` 移除已保存的内容 |
| `archivist-collection` | 检查 hooks 的投递情况和后台分析状态 |

Antigravity 包有自己的命令。`collection`、`analysis` 和 `register` 只有该包的 CLI 能识别，`plugin/bin/archivist --target antigravity` 不能。`panel` 在通用 CLI 中也有，但该包的 CLI 会同时登记项目：

| 命令 | 作用 |
|---|---|
| `node <plugin-root>/bin/archivist collection [--root <project>]` | 已投递的 hooks 事件和采集状态的汇总 |
| `node <plugin-root>/bin/archivist analysis [status\|enable\|disable\|run] [--root <project>]` | 查看状态、启用、关闭，或对分析队列执行一次处理 |
| `node <plugin-root>/bin/archivist register [--root <project>]` | 把项目目录登记到面板的列表中 |
| `node <plugin-root>/bin/archivist panel [--root <project>]` | 在浏览器中打开独立的本地 Web 面板；同时登记项目 |

这里的 `<plugin-root>` 是仓库克隆中 `plugin-antigravity/` 的路径。其余 CLI 命令的行为与其他平台相同，见[通用 CLI](cli.md)。

## 界面

面板是一个 MCP App：`ui://archivist/panel.html`。它会适配 Antigravity 的浅色和深色主题，可以通过以下方式打开：
- 右侧辅助面板（`aux_pane`）的菜单；
- 左侧边栏（`global`）；
- `archivist_panel` 工具或 `archivist-panel` 技能。

面板包含：

- **顶栏**：
  - 项目选择；
  - “+ Проект”（+ 项目）：按绝对路径添加项目文件夹；
  - “↻”：刷新数据。
- **分析**：“Вкл. анализ”（启用分析）和“Выкл. анализ”（关闭分析）。分析启用期间会显示“Запустить”（运行）按钮，用于检查分析队列。
- **“Инициализировать .archivist/”**（初始化 .archivist/）：用于还没有知识库的项目。
- **“Записи”（条目）选项卡**：
  - 按标题、正文和路径搜索；
  - 筛选器“Все”（全部）、“Команды”（命令）、“Ловушки”（陷阱）、“Решения”（决策）、“Процедуры”（流程）；
  - “+ Запись”（+ 条目）：新条目表单，包括类型、标题、内容、原因（决策必填）和路径；
  - “Убрать”（移除）：弃用条目并注明原因。
- **“Ревью”（审核）选项卡**：每个提议都有“Принять”（接受）和“Отклонить”（拒绝）按钮。需要人来决定的提议标记为“Решение человека”（人工决定）。接受操作受 fingerprint 保护：自显示以来发生过变化的提议不会被应用。
- **“Отчёты”（报告）选项卡**：选择和查看报告。
- **“Консоль”（控制台）选项卡**：
  - 会话、hooks 事件、模型调用和失效条目的计数器；
  - “Перегенерировать правила (render)”（重新生成规则）和“Проверить базу (lint)”（检查知识库）按钮；
  - 控制台命令速查表。

面板每 4 秒刷新一次。它的 MCP 服务器每 5 秒轮询最多五个已登记的项目。界面刷新不会调用模型。

无法在面板中修改现有条目：只能添加新条目或弃用条目。界面目前只有俄语版。

## 后台分析

分析默认关闭。可以点击面板中的“Вкл. анализ”（启用分析）按钮启用，也可以在项目目录中执行：

```bash
node /absolute/path/to/archivist/plugin-antigravity/bin/archivist analysis enable
node /absolute/path/to/archivist/plugin-antigravity/bin/archivist analysis status
```

分析过程：
- 启用后，由一个独立的 `agy` CLI 进程处理清理后的摘要，所有变更都送交审核。进程的启动方式如下：

  ```
  agy --output-format json --disable-slash-commands --print-timeout <N>s --json-schema <schema> [--model <model>] -p <prompt>
  ```
- 队列处理程序在 `Stop` 和 `SessionStart` 时启动。此外，插件的 MCP 服务器每 5 秒也会为面板列表中的项目启动它，最多五个项目。
- 新消息会重新计算等待时间，并取消过时的分析。
- 队列和每日限额保存在磁盘上。
- 出错时，分析在 15 分钟后重试，总共最多尝试三次。
- `analysis run` 会对队列执行一次处理。

按以下顺序查找 `agy`：

1. 设置中的 `antigravity.cliPath`；
2. 环境变量 `ARCHIVIST_AGY_BIN`；
3. `/Applications/Gemini.app/Contents/Helpers/agy`、`/Applications/Antigravity.app/Contents/Helpers/agy`、`/opt/homebrew/bin/agy`、`/usr/local/bin/agy`；
4. `PATH` 中的 `agy`。

如果 `agy` 需要登录，分析会给出提示。请登录 `agy` 后重新运行分析。

## 设置

| 配置项 | 默认值 | 含义 |
|---|---|---|
| `antigravity.enabled` | `false` | 在项目中启用后台分析；也可以通过 `analysis enable` / `disable` 或在面板中修改 |
| `antigravity.model` | `""` | 运行 `agy` CLI 时使用的模型；留空表示使用 CLI 的默认模型 |
| `antigravity.cliPath` | `""` | `agy` 的显式路径；留空时按上文所述查找 `agy` |
| `antigravity.timeoutSeconds` | `120` | 等待 `agy` CLI 响应的超时时间 |
| `antigravity.maxCallsPerDay` | `20` | 每天最多尝试分析的次数，包括重试 |

Antigravity 始终基于摘要进行分析，并把所有变更送交审核。配置项 `analyzer.reflect`、`analyzer.curateModel`、`apply.auto*` 和 `review.promoteOnRepeat` 不影响分析。在这里，`apply.auto*` 只作用于项目初始化时记录的命令。空闲时长通过 `analyzer.idleSeconds` 设置，每日 token 预算通过 `analyzer.maxTokensPerDay` 设置。预算的计算方式见[设置](configuration.md#分析预算)页面。

Claude Code 的额度窗口和报告相关参数不适用于 Antigravity。`memory.*` 配置项在所有平台上都生效，见[外部记忆](memory.md#项目设置)。

## 存储的内容与发送给模型的内容

- 未启用分析时，项目中只保存事件元数据，其中的标识符经过哈希处理。
- 本地注册表 `~/.gemini/antigravity/archivist-state.json` 保存最多 30 个项目以及最多 200 条会话 ID 哈希与项目的映射。设置 `"enabled": false` 后，hooks 只更新项目信息。
- 启用分析时，清理后的摘要保存在 `.archivist/.local/antigravity/` 中，并与相关知识一起传给 `agy` CLI 进程。调用会消耗已授权的 `agy` CLI 的额度。
- 面板通过插件的 MCP 服务器在本地运行。显示和刷新数据不会调用模型。启用分析时，这个服务器还会对队列中的任务运行分析，“Запустить”（运行）按钮也是如此。

## 限制

- 仅支持 macOS 和 Linux。内置的 `node` 和 `agy` 查找路径中，有一部分只存在于 macOS。如果在 Linux 上找不到 `agy`，请在 `antigravity.cliPath` 中指定它的路径。
- 绑定到路径的条目不会自动加载：智能体通过 `archivist-recall` 查找它们。
- 没有会话 baseline 对比。

## 卸载

```bash
node /absolute/path/to/archivist/plugin-antigravity/bin/archivist uninstall
```

然后在 Customizations 中停用插件，并删除符号链接 `~/.gemini/config/plugins/archivist`。

`uninstall` 删除的内容：
- 不带选项时，删除 `.archivist/antigravity/rules/` 中的规则和 `.agents/skills/archivist-*/` 中的流程。
- `.agents/skills/` 目录与 Codex 共用。如果项目接入了 Codex，它的流程会消失，直到它的下一个会话开始。
- `--purge` 还会删除所有平台共享的知识库 `.archivist/`。
- `~/.gemini/antigravity/archivist-state.json` 中面板的项目列表会保留。

完整的移除步骤见[从项目中移除](cli.md#从项目中移除)。

---

[← 全部文档](README.md)

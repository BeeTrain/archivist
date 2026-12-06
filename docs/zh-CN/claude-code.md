# 适用于 Claude Code 的 Archivist

[English](../en/claude-code.md) · [Русский](../ru/claude-code.md) · **简体中文**

在 Claude Code 中，Archivist 以 mod 的形式运行：采集任务上下文，自行启动分析，并直接在会话中显示结果。这是插件功能最完整的版本：只有在这里，高置信度条目才能免审核直接应用，任务才会与 baseline 对比。

## 环境要求

- Claude Code ≥ 2.1.290：终端、桌面版或 VS Code。
- `PATH` 中有 Node.js ≥ 20：`archivist` CLI 是一个 Node 脚本。
- 不需要单独的 API 密钥：分析通过会话本身的授权进行。

## 安装与更新

在 Claude Code 会话中执行：

```
/plugin marketplace add BeeTrain/archivist
/plugin install archivist@archivist
```

然后执行 `/reload-plugins` 或开始新会话。

准备项目不是必需的。可以让智能体在 Bash 工具中执行 `archivist init`：只要插件处于启用状态，它的 CLI 就可以在那里以 `archivist` 调用。该命令会：
- 创建 `.archivist/`；
- 记录 `package.json`、`Makefile`、`justfile`、`Cargo.toml` 和 `go.mod` 中的构建、测试和 lint 命令。

在终端中更新：

```bash
claude plugin marketplace update archivist
claude plugin update archivist@archivist
```

更新后执行 `/reload-plugins` 或开始新会话。

## Claude Code 中的工作方式

- 任务进行期间，mod 在不调用模型的情况下记录过程日志：提示词、智能体的回答（每轮最多 2000 个字符）、工具目标、命令错误、已加载的规则和 token 消耗。
- 会话空闲下来后，mod 启动[后台分析](#后台分析)。高置信度条目立即应用，其余的进入审核。
- 知识通过 Claude Code 的规则送达智能体：
  - `.claude/rules/archivist/core.md` 在每个会话开始时加载。它限制在 60 行、6000 个字符以内，其中的决策只写标题和第一句话。
  - `.claude/rules/archivist/<area>.md`：针对特定代码区域的事实和决策，frontmatter 中带有 `paths:`。只有当智能体处理相应文件时，Claude Code 才会加载这样的文件。
  - 流程会变成 `.claude/skills/archivist-*/SKILL.md` 中的 skills。
- 生成的 `core.md` 会提示智能体在探索项目之前，先用 `archivist recall <words>` 命令查找知识。
- 如果你已同意把知识保存到智能体的记忆中，并且有条目等待转存，mod 会在会话启动的上下文中加一行 `Archivist memory: …`，状态栏显示 `· N for memory`。详细信息见[外部记忆](memory.md)页面。

## 命令与技能

会话中可以使用 mod 命令 `/archivist`：

| 命令 | 作用 |
|---|---|
| `/archivist` | 最近一个已分析任务的完整报告 |
| `/archivist status` | 各类型条目的数量、待审核的数量、是否有尚未结束的任务 |
| `/archivist review` | 分析器没有把握自行应用的提议 |
| `/archivist apply <n\|id\|1,3\|all>` | 按原样记录提议 |
| `/archivist skip <n\|id\|1,3\|all>` | 拒绝；相近的新增不会再被提出 |
| `/archivist health` | 一份关于本项目运行情况的汇总：知识库、一周内的分析、故障、消耗、未使用的条目、`lint` 的发现，以及需要做什么 |
| `/archivist stats` | 最近任务相对 baseline 的指标，以及每个条目的效果 |
| `/archivist recall <words>` | 按主题查找条目：比在代码中搜索更省；只搜索账本 |
| `/archivist edit <id> [--title "…"] [--content "…"] [--why "…"] [--paths "…"]` | 修改已记录的内容；传入空的 `--paths ""` 会解除路径绑定 |
| `/archivist deprecate <id> --reason "…"` | 弃用条目；它连同原因保留在账本中 |
| `/archivist log` | 后台分析诊断：mod 日志的最后几行 |
| `/archivist memory` | 转存到智能体的记忆：同意、记忆中有多少条目、多少在等待、多少已推迟，见[外部记忆](memory.md) |

参数规则：
- `apply` 和 `skip` 接受 `review` 中的编号、提议 id，以及用逗号或空格分隔的列表。`all` 只能作为唯一的参数使用。
- 每次执行 `apply` 或 `skip` 后，剩余提议会重新编号。
- 未知的子命令会显示报告。因此，`init` 和其他 CLI 命令要在 Bash 中执行，而不是通过 `/archivist`。

技能：

| 技能 | 作用 |
|---|---|
| `/archivist:triage` | 智能体自行对照代码检查技术性提议并加以处理，只就决策和删除询问你 |
| `/archivist:remember [what]` | 手动记录命令或陷阱 |
| `/archivist:decide [what]` | 以 ADR 形式记录决策：附带原因和被否决的方案 |
| `/archivist:memory [retry\|clear]` | 把条目转存到连接在智能体上的记忆中：保存新增和修改的条目，移除已弃用的；`clear` 移除所有已保存的内容 |

CLI 命令（`archivist init`、`lint`、`gc`、`doctor` 等）见[通用 CLI](cli.md)。

## 界面

分析结果会立即显示：
- 状态栏中的一行简短信息，例如“📚 +2 entries · 1 to review · /archivist”；
- toast；
- 下一条回复下方的一行信息；
- 通过 `/archivist` 查看的完整报告。

报告列出已记录和已提议的内容，以及每个步骤的消耗。

模式由配置项 `report.mode` 设定：
- `quiet`（默认）：状态栏、toast 和回复下方的一行信息；
- `rewake`：把报告作为新的一轮发给会话，这会让模型多进行简短的一轮。

## 后台分析

会话空闲下来后启动分析：默认在一轮结束 90 秒后（`analyzer.idleSeconds`）。分析分四步进行。

1. 以确定性的方式统计损耗信号：首次编辑前的读取、重复读取、先失败后修正的命令、用户的纠正。琐碎的任务会被跳过（阈值为 `analyzer.minToolCalls`），大多数任务本就不应产生任何内容。
2. **reflect**：基于主模型自己的对话记录，向它追加一个简短的问题（`$.model.fork`），上下文取自 prompt cache。以下四种情况下，reflect 不使用 `fork`，而是基于摘要进行：当前上下文超过 `analyzer.forkMaxContextTokens`；`analyzer.reflect` 等于 `"digest"`；任务来自已经结束的会话；`fork` 返回错误或空回答，或者 120 秒内没有回答。
3. **curate**：`analyzer.curateModel` 指定的模型（默认 haiku）把笔记转换成针对条目的增量操作：`add`、`update`、`reinforce`、`deprecate`。它只能看到最相关的现有条目。
4. **validate**：所有平台通用的确定性代码检查这些操作，并决定哪些立即应用。具体机制见 [Archivist 的工作原理](how-it-works.md)。

免审核直接应用的条目，置信度须不低于 `apply.autoConfidence`（0.8），且类型须在 `apply.autoTypes` 之内。如果在第一个提议仍在等待时，同一命令或陷阱再次被提出，它会被自动记录（`review.promoteOnRepeat`）。决策和删除不会因重复而应用。

每个步骤的消耗都写在报告中，并计入每日预算 `analyzer.maxTokensPerDay`。`fork` 读取会话已缓存的上下文，因此计入的是缓存读取和一个简短的回答，然后是在 haiku 上进行的 curate。只要订阅额度窗口的占用达到或超过 `analyzer.maxRateLimitPercent`，就不会启动分析。

## 指标与诊断

Claude Code 会度量：
- 每个任务：token、工具、读取和错误；
- 条目的使用情况：特定代码区域的规则被加载、命令被执行、分析确认了条目、智能体反馈条目有用或有误。`core.md` 的加载不计入：它在每个会话中都会加载。

这份历史决定了 `core.md` 触及预算上限时保留哪些条目，以及 `gc` 会提议弃用哪些条目。详见[使用历史](how-it-works.md#使用历史)。

- `/archivist stats`：最近任务相对 baseline 的指标，以及每个条目的效果。
- `archivist baseline [--before <date>]`：引入 Archivist 之前项目各会话的指标，从这些会话的对话记录中收集。
- `/archivist health`：一份关于项目运行情况和需要做什么的汇总。
- `/archivist log`：后台分析的诊断。
- `archivist doctor`：检查 Node、配置、账本、规则预算和 Claude Code 版本。

## 设置

`.archivist/config.json` 的通用配置项见[设置](configuration.md)页面。以下配置项只在 Claude Code 中生效；`apply.autoConfidence` 和 `apply.autoTypes` 在任何平台上还会被 `init` 读取：

| 配置项 | 默认值 | 含义 |
|---|---|---|
| `analyzer.reflect` | `"fork"` | `fork`：基于主模型的上下文向它提问；`digest`：只用 haiku 基于摘要分析 |
| `analyzer.forkMaxContextTokens` | `300000` | 当前上下文超过此值时，reflect 基于摘要进行，不使用 `fork`：`fork` 的成本随会话增长 |
| `analyzer.curateModel` | `"haiku"` | 用于 curate 的模型 |
| `analyzer.maxRateLimitPercent` | `90` | 额度窗口的占用达到或超过此值时不进行分析 |
| `analyzer.useCredits` | `false` | 即使订阅窗口（`five_hour`、`seven_day`）已满也进行分析。此时分析消耗 usage credits，没有 credits 就会失败。网关的消费限额（`spend_limit`）始终有效 |
| `apply.autoConfidence` | `0.8` | 免审核应用的置信度阈值 |
| `apply.autoTypes` | `command, gotcha, decision` | 哪些类型可以免审核应用 |
| `review.promoteOnRepeat` | `true` | 在第一个提议仍在等待时再次被提出的命令或陷阱会自动应用 |
| `report.mode` | `"quiet"` | `quiet`：状态栏、toast、回复下方的一行信息；`rewake`：把报告作为新的一轮发给会话 |
| `report.toastMs` | `15000` | toast 显示多久 |

配置项 `memory.enabled` 和 `memory.project` 见[外部记忆](memory.md#项目设置)页面。

## 外部记忆

Archivist 自己不会连接记忆。条目由智能体用连接到 Claude Code 会话的记忆来保存：MCP 服务器或记忆插件。这由技能 `/archivist:memory` 完成：它是 `triage`、`remember` 和 `decide` 的最后一步，并在第一次保存之前问一次你是否同意。后台分析应用的条目会在下一次使用 Archivist 之后，或下一个会话开始时进入记忆。详细信息见[外部记忆](memory.md)页面。

## 存储的内容与发送给模型的内容

- 会话数据保留在 `.archivist/.local/` 中：任务报告（含提示词摘录、会话 id 和 token 消耗）、指标以及条目的使用历史。这个目录不会进入 git。在分析之前，任务的过程日志保存在项目之外的插件存储中。
- 数据只通过会话的授权传给模型。reflect 收到的是基于会话上下文的问题（或摘要），curate 收到的是笔记和最相关的现有条目。
- 条目由智能体转存到外部记忆，而且只在你同意之后。详见[外部记忆](memory.md#发送到记忆的内容)页面。

所有平台的整体情况见[隐私与成本](privacy.md)页面。

## 限制

- eval 用例不覆盖 mod 的后台分析：要通过 `/archivist log` 和 `/archivist stats` 实际检验。
- 在 Claude Code profile 下，Web 面板 `archivist panel` 显示的是 Codex 的分析状态，也就是默认显示“Фоновый анализ выключен”（后台分析已关闭），尽管 mod 实际在分析任务。Claude Code 中的分析状态请通过 `/archivist health` 和 `/archivist log` 查看。

## 卸载

让智能体在 Bash 工具中执行：

```bash
archivist uninstall
```

该命令会移除 Claude Code 生成的规则和 skills，手写的内容会保留。加上 `--purge` 选项时，还会删除共享的 `.archivist/`，即所有平台的知识和本地数据。然后卸载插件：

```
/plugin uninstall archivist@archivist
```

`uninstall` 不会动外部记忆中的条目。如果也需要从那里移除，请在卸载插件之前调用 `/archivist:memory clear`。完整的移除步骤见[从项目中移除](cli.md#从项目中移除)。

---

[← 全部文档](README.md)

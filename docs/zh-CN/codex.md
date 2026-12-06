# 适用于 Codex 的 Archivist

[English](../en/codex.md) · [Русский](../ru/codex.md) · **简体中文**

`plugin-codex/` 包采用 `.codex-plugin/plugin.json` 格式，包含技能和 command hooks。它支持：
- 手动保存知识；
- 采集任务元数据；
- 通过已安装的 Codex CLI 进行后台分析。

分析需要为每个项目单独启用，默认关闭。不需要单独的 API 密钥。

## 环境要求

- 支持插件和 command hooks 的 Codex。
- Codex 运行环境中有 Node.js ≥ 20：hooks 会运行 `node "${PLUGIN_ROOT}/bin/archivist" hook`。
- 后台分析需要已安装并完成授权的 Codex CLI，且可在 `PATH` 中以 `codex` 调用。

## 安装与更新

```bash
codex plugin marketplace add BeeTrain/archivist
codex plugin marketplace upgrade archivist
codex plugin add archivist-codex@archivist
```

插件市场文件 `.agents/plugins/marketplace.json` 指向发布标签中的 `plugin-codex/` 包，因此安装时无需构建。更新时，再次执行最后两条命令即可。

安装后：

1. 在 Codex 设置中启用插件，检查它的 hooks 并信任它们。
2. 在目标项目中调用 `setup` 技能。它会创建 `.archivist/`，记录项目命令并运行诊断。
3. 开始新的聊天，给智能体一个小任务，让它调用几个工具并结束这一轮。
4. 调用 `collection` 技能，检查事件投递情况。

可以立即通过 `remember` 和 `decide` 保存知识。后台分析需要单独启用，见[后台分析](#后台分析)。

平台文档：[打包与本地 marketplace](https://developers.openai.com/plugins/build/plugins)、[hooks 与信任](https://learn.chatgpt.com/docs/hooks)。

## Codex 中的工作方式

- Hooks：`SessionStart`、`UserPromptSubmit`、`PostToolUse`、`Stop`、`Interrupt`、`SessionEnd`。
- 在 `SessionStart` 时，插件会重建视图，并把简短的 core 上下文传给智能体。
- 如果你已同意把知识保存到智能体的记忆中，并且有条目等待转存，`SessionStart` 会在 core 之后加一行 `Archivist memory: …`，见[外部记忆](memory.md)。
- 绑定到路径的条目可以通过 `recall` 技能获取。它们的 glob frontmatter 作为元数据保存，而 Codex 没有按 glob 自动加载的机制。
- Codex 的视图位于 `.archivist/codex/rules/`，流程位于 `.agents/skills/archivist-*/`。该目录与 Antigravity 共用。Claude Code 的视图由其适配器更新，Codex 不会删除它们。
- 未启用分析时，hooks 只保存事件元数据。启用分析后，还会保存有限的摘要：请求、最终回复、工具目标和简短的错误信息。不会读取 Codex 的对话记录。
- 在启用了插件的任何仓库中，即使没有执行 `setup`，hooks 也会运行：
  - 它们会创建包含事件元数据的 `.archivist/`；
  - `SessionStart` 会写入 `INDEX.md` 和 `core.md`。

  要在某个仓库中关闭 Archivist，请在 `.archivist/config.json` 中设置 `"enabled": false`。

## 命令与技能

让智能体按名称调用技能：

| 技能 | 作用 |
|---|---|
| `setup` | 准备项目并运行诊断 |
| `panel` | 实时面板，包含条目、搜索、审核队列和分析状态 |
| `recall` | 在探索项目之前查找知识；查完账本后，智能体会用同样的词在连接的记忆中也搜索一遍 |
| `remember` | 保存命令或陷阱 |
| `decide` | 以 ADR 形式记录决策 |
| `triage` | 检查并处理提议；决策和删除需与用户确认 |
| `memory` | 把条目转存到连接在智能体上的记忆中；`retry` 处理已推迟的条目，`clear` 移除已保存的内容 |
| `collection` | 检查事件采集和分析，保存当前聊天中的知识 |

Codex 聊天中不会注册 `/archivist …` 命令：对知识库的操作通过技能和 CLI 完成。Codex 包有自己的命令：

| 命令 | 作用 |
|---|---|
| `node <plugin-root>/bin/archivist collection` | 已投递事件和采集状态的汇总 |
| `node <plugin-root>/bin/archivist analysis [status\|enable\|disable\|run]` | 查看分析状态、启用、关闭，或处理分析队列（遵守空闲时长和预算） |
| `node <plugin-root>/bin/archivist panel [--root <project>]` | 本地面板；进程需要保持运行 |

- `collection` 和 `analysis` 作用于当前目录中的项目，因此请在项目目录中运行它们。它们不支持 `--root` 选项：`analysis --root` 会报错退出，而放在动作之后（`analysis enable --root`）或用于 `collection` 时，这个选项会被悄悄忽略。
- 其余 CLI 命令（`init`、`doctor`、`recall`、`review`、`apply` 等）的行为与其他平台相同，并接受 `--root`。命令列表见[通用 CLI](cli.md)。

`<plugin-root>` 是已安装的 `plugin-codex/` 包所在的目录。它的位置取决于 Codex。Archivist 的技能会自行找到它，因此最简单的做法是让智能体来执行这些命令。

## 界面

可以说“打开 Archivist 面板”，或调用 `panel` 技能。它会启动一个本地进程，并在 Codex 的内置选项卡中打开面板；如果没有内置选项卡，则给出可在浏览器中打开的地址。

面板显示：
- 有效条目的数量；
- 审核队列；
- 浏览和搜索；
- 分析状态。

点击计数器可切换列表，搜索框用于筛选列表。数据每三秒刷新一次。

面板只用于显示数据：应用和拒绝提议需要在聊天中通过 `triage` 技能或 CLI 命令 `apply` 和 `skip` 完成。面板界面目前只有俄语版。

手动启动：

```bash
node /absolute/path/to/plugin-codex/bin/archivist panel --root /path/to/project
```

打开输出的地址，并保持进程运行。进程停止后面板不再刷新，界面会提示连接已断开。要结束手动启动的进程，请按 Ctrl+C。

服务器只监听本地地址，面板地址中带有随机的访问令牌。面板不会修改知识库。不要把带令牌的地址保存到提交中。

## 后台分析

在项目文件夹中执行：

```bash
node /absolute/path/to/plugin-codex/bin/archivist analysis enable
node /absolute/path/to/plugin-codex/bin/archivist analysis status
```

分析过程：
- 一轮结束并空闲 90 秒（`analyzer.idleSeconds`）后，会启动一个独立的 Codex 进程。
- 新消息会推迟分析：已开始的调用会被取消，过时的结果会被丢弃。
- 摘要由 hooks 传入的 `prompt` 和 `last_assistant_message` 字段以及工具元数据组成。不会读取对话记录。
- 如果没有请求文本，任务会被标记为上下文不足，不会调用模型。

所有知识变更都会进入审核，包括对现有条目的更新和确认。自动应用和重复时自动采纳均已关闭。面板显示分析状态和提议数量。

子进程是隔离运行的。它是满足以下条件的 `codex exec`：
- 工作文件夹是临时的，访问模式为只读；
- 用户配置、hooks、插件、命令、搜索和已连接的应用均被禁用；
- 提示词通过 stdin 传入；
- 输出按 schema 校验，包含工具调用的结果会被拒绝。

调用会消耗 Codex 账号的额度。如果授权不可用，分析会以错误结束。不会转而使用单独付费的 API。

队列和每日调用计数器保存在 `.archivist/.local/codex/` 中：
- 同一项目的进程使用带 heartbeat 的锁；
- 出错后 15 分钟重试，最多尝试三次；
- 无法提前获知账号剩余的额度窗口，因此服务错误按调用错误处理。

`analysis disable` 会停止后续分析，同时保留队列和已记录的上下文。

`analysis run` 在当前终端中手动启动队列处理程序：
- 它遵守空闲时长和预算。
- 只要队列中还有已排期的任务（包括推迟 15 分钟的重试），它就不会退出。因此该命令可能运行很长时间。
- 如果分析已关闭，或者已有另一个进程在处理队列，命令会立即退出。

通常不需要运行它：处理程序会在 `SessionStart` 时、每轮结束或被中断时以及会话结束时自动启动。

## 设置

在 `.archivist/config.json` 中：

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

| 配置项 | 默认值 | 含义 |
|---|---|---|
| `codex.enabled` | `false` | 在项目中启用后台分析；也可以通过 `analysis enable` / `disable` 修改 |
| `codex.model` | `""` | 单独运行 Codex CLI 时使用的模型；留空表示使用 CLI 的默认模型 |
| `codex.timeoutSeconds` | `120` | 等待 CLI 响应的超时时间 |
| `codex.maxCallsPerDay` | `20` | 每天最多尝试分析的次数，包括重试 |

Codex 始终基于摘要进行分析，并把结果送交审核。配置项 `analyzer.reflect`、`analyzer.curateModel`、`apply.auto*` 和 `review.promoteOnRepeat` 不影响分析。在这里，`apply.auto*` 只作用于 `init` 记录的命令。Claude Code 的额度窗口和报告相关参数不适用于 Codex。

空闲时长通过 `analyzer.idleSeconds` 设置，每日 token 预算通过 `analyzer.maxTokensPerDay` 设置。预算的计算方式见[设置](configuration.md#分析预算)页面。

## 存储的内容与发送给模型的内容

共享的事实来源是 `.archivist/ledger.jsonl`。ADR 和审核队列与 Claude Code 兼容。

事件以单独的文件保存在 `.archivist/.local/codex/events/<hash-session>/` 中：
- 该目录会自动加入本地 gitignore。
- 会话、轮次和调用的标识符都经过哈希处理。
- 同一 `tool_use_id` 的工具事件重复投递时，不会产生重复项。

保存的内容：
- **始终保存**：时间、事件类型、工具名称、payload 字段名，以及 `apply_patch` 标头中的相对路径（会应用 `privacy.excludePaths`）。分析关闭时，不保存提示词、回复、命令、补丁、结果的文本，也不保存对话记录。
- **启用分析时**，会在 `tasks/` 中保存有限的摘要：请求、最终回复、工具目标和简短的命令错误。不保存补丁和完整的工具结果。写入前会遮盖敏感信息，并丢弃包含被排除路径的行。

诊断事件保留在本机。在明确启用分析的情况下，清理后的摘要和相关条目会通过 Codex 传给模型。目前还没有文件轮转，因此请留意该目录的大小。在发送采集到的事件以协助排查问题之前，请先检查其中是否有隐私数据。

## 限制

- 包校验器检查结构和路径，但不能代替 Codex 客户端实际加载插件。已安装版本的实际安装情况和真实 payload 需要在接入时检查。
- 不同客户端的 payload 格式可能不同。摘要是否完整取决于 hooks 传入的字段。子智能体的工作结果和嵌套工具调用的内容不会自动还原。
- Codex 中没有会话 baseline 对比。
- 面板只显示数据，提议需要通过 `triage` 处理。

## 卸载

```bash
node /absolute/path/to/plugin-codex/bin/archivist uninstall
```

然后在 Codex 设置中停用或删除插件。

`uninstall` 删除的内容：
- 不带选项时，删除 Codex 生成的视图：`.archivist/codex/rules/` 中的规则和 `.agents/skills/archivist-*/` 中的流程。
- `.agents/skills/` 目录与 Antigravity 共用。如果项目接入了 Antigravity，它的流程会消失，直到它的下一个会话开始。
- `--purge` 还会删除共享知识库 `.archivist/`：账本、设置、ADR 以及所有平台的本地数据。只有在想彻底删除项目知识时才使用它。

完整的移除步骤见[从项目中移除](cli.md#从项目中移除)。

---

[← 全部文档](README.md)

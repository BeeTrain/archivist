# 外部记忆

[English](../en/memory.md) · [Русский](../ru/memory.md) · **简体中文**

Archivist 自己不会连接记忆系统。项目条目由智能体用连接到它的记忆来保存：MCP 服务器或记忆插件。Archivist 只记账：哪些已经在记忆中，哪些在等待，哪些该移除。这在 Claude Code、Codex、OpenCode 和 Antigravity 中的工作方式相同，不需要任何设置。

## 为什么需要它

很多人都在使用智能体的长期记忆：OpenViking、mem0 等。项目知识放进这样的记忆后，其他智能体和其他项目也能看到，而不只是这个仓库中的会话。

账本 `.archivist/ledger.jsonl` 仍是事实来源，记忆得到的是它的副本：
- 新增和修改的条目会追加到记忆中；
- 已弃用的条目会从记忆中移除。

没有连接记忆时，Archivist 照常工作：知识通过规则文件和 `recall` 送达智能体。

## 工作方式

1. Archivist 根据账本算出两个列表：要保存的和要移除的。
2. 用户同意且智能体核实连接后，用 `archivist memory pending --json --memory <名称>` 获取待处理项，每次最多 20 项。
3. 智能体用自己的记忆工具保存和删除这些项。
4. 智能体用命令 `archivist memory done` 和 `archivist memory skip` 报告做了什么。

这些步骤在 `memory` 技能中为智能体写明。每个平台的包里都有这个技能。

记账文件位于 `.archivist/.local/agent-memory.json`，每个平台各一份：同一台机器上，不同智能体的记忆可能不同。每个平台记录同意、记忆名称、已发送的和已推迟的条目。`.local/` 目录不会进入 git。

列表包含：
- **要保存**：记忆中还没有的有效条目，或发送之后又发生变化的条目；
- **要移除**：已发送、但账本已将其弃用的条目。

列表不包含：
- 所有证据文件都已消失的条目；
- 不在这个项目副本的账本中的条目：它们可能是其他分支写的；
- 已推迟的条目，即记忆工具无法保存或删除的条目。被推迟的保存请求会在该条目变化时回到列表中。

记忆项的样子：
- 键为 `archivist/<project>/<id>`（如果记忆支持按键保存条目）。项目是去掉协议和 `.git` 的 `origin` 地址，例如 `github.com/beetrain/archivist`，或 `memory.project` 的值；
- 文本：标题、事实本身、原因和适用范围；
- 最后一行是署名 `Project: <project> · Archivist <id> · updated <time>`。智能体凭它找到该记忆项，并看出记忆中保存的是条目的哪个版本。

```text
# Mod code has no Node types

Gotcha: Typecheck it with `tsc -p tsconfig.mod.json`
Why: the mods runtime has no Node
Where: src/adapters/**

Project: github.com/beetrain/archivist · Archivist gk-1 · updated 2026-10-23T10:00:00.000Z
```

## 同意

第一次保存之前，智能体会问一次是否把项目知识保存到记忆中，并说出这份记忆的名称。每个项目副本、每个平台各问一次，而且只在你已经在使用 Archivist 时才问：在 `triage`、`remember`、`decide` 之后，或直接调用 `memory` 技能时。每个 git worktree 分别保存同意状态和转存记录。

| 状态 | 如何进入 | 智能体得到什么 |
|---|---|---|
| 未询问 | 初始状态 | Archivist 命令之后的一行提醒；不提供条目文本 |
| 是 | `archivist memory allow --memory <name>` | 两个列表，以及会话开始时的一行提示 |
| 否 | `archivist memory deny`、`archivist memory clear` | 除清理列表外什么都没有 |
| 没有记忆 | `archivist memory none` | 什么都没有 |

- **同意与记忆名称绑定**，名称取智能体所见：即 MCP 服务器或插件的名称。如果智能体要写入另一个名称的记忆，它会再问一次。同意新的记忆之后，已发送条目的记账会重新开始，因为新记忆里没有这些项。名称区分大小写。
- **回答“否”和“没有记忆”之后不再有提醒。** 想重新回到这个问题，请自己调用 `memory` 技能。
- **在“是”之后改为“否”不会删除任何东西。** `archivist memory status` 会显示记忆中还剩多少条目。要移除它们，用 `clear`。

## 智能体何时转存

- **使用 Archivist 之后。** 如果有内容在等待，并且同意为“是”或“未询问”，`add`、`apply`、`edit` 和 `deprecate` 命令会在输出末尾加一行 `Archivist memory: …`。`triage`、`remember` 和 `decide` 技能的最后一步会检查这一行，并启动 `memory` 技能。
- **会话开始时。** 如果同意为“是”且有内容在等待，智能体会得到一行提示：有多少条目在等待，以及用哪个技能转存它们。

| 平台 | 会话开始时这一行放在哪里 |
|---|---|
| Claude Code | 会话启动的上下文中；状态栏显示 `· N for memory` |
| Codex | `SessionStart` hook 的上下文中，在 `core.md` 之后 |
| OpenCode | 在有内容等待期间，插件在模型请求之前加入的文本中 |
| Antigravity | `SessionStart` hook 的消息中，在 `core.md` 之后 |

每次调用，技能转存一个批次，最多 20 项。其余的等下一次。

在 Claude Code 中，后台分析应用的条目会晚一些进入记忆：在下一次 `triage`、`remember`、`decide`、直接调用技能之后，或下一个会话开始时。

## 命令

| 命令 | 作用 |
|---|---|
| `archivist memory`、`archivist memory status` | 项目是否启用转存、同意与记忆名称、记忆中有多少条目、多少在等待、多少需要移除、多少已推迟 |
| `archivist memory pending [--memory <名称>] [--json] [--retry]` | 显示同意状态、记忆名称和数量。名称匹配时才返回一批待保存条目及待移除条目的键和署名 |
| `archivist memory done <mark…>` | 标记已完成的项 |
| `archivist memory skip <mark…>` | 推迟记忆工具做不了的项 |
| `archivist memory allow --memory <name>` | 记录同意和记忆名称 |
| `archivist memory deny` | 记录拒绝 |
| `archivist memory none` | 记录智能体没有连接记忆 |
| `archivist memory clear` | 记录拒绝并开始清理 |

- **标记。** 原样传递 `pending` 返回的 `mark`。它只适用于同一工作副本、平台和同意状态。如果确认保存的是已有变更或已弃用的旧版本，Archivist 会继续跟踪该副本，安排更新或移除。 如果外部操作完成后、执行 `done` 之前同意状态发生变化，Archivist 仍会为同一目标记下结果。较晚确认的保存仍可清理；如果已重新授权，较晚确认的移除会让有效条目重新进入待保存队列。
- **核对名称和同意状态。** 缺少 `--memory` 或名称不匹配时，`pending` 只返回元数据。保存操作需要同意，清理键仅向匹配的记忆提供。
- **`--retry`** 把已推迟的条目放回列表。
- **清理。** 执行 `clear` 后，使用匹配的 `--memory` 调用 `pending` 获取已确认及已发出保存请求的键、署名和已知版本。即使确认丢失，智能体也能检查可能存在的副本。智能体会保留外部的更新版本，例如由另一个工作副本写入的版本。`done` 将已移除的条目移出记录。`skip` 会推迟移除并继续跟踪。再次执行 `clear` 会重试推迟的移除。
- **技能。** 不带参数的 `memory` 转存一个批次。带 `retry` 参数时，它也处理已推迟的条目；带 `clear` 参数时，它把所有已保存的内容从记忆中移除，并走完所有批次。
- **在 Claude Code 中**，命令 `/archivist memory` 显示同样的状态。技能的调用方式是 `/archivist:memory`。

`allow`、`deny`、`none` 和 `clear` 命令记录的是人的回答。它们由智能体在你回答之后执行，也可以手动执行。

## 发送到记忆的内容

- 发送到记忆的是条目的文本：标题、内容、原因、适用范围和署名。敏感信息在写入账本时就已被遮盖。
- 报告、指标、提示词和回答不会发送到记忆。
- Archivist 不访问记忆，也不向它发送查询。查询由智能体在在转存或清理时查找已有记忆项时自己构造。
- 在同意不是“是”之前，没有任何 `archivist memory` 命令会向智能体提供条目文本。

## Archivist 不保证的事项

条目是由模型转存的，而不是由代码，所以保证比直接连接少：

- **送达。** 如果智能体没有执行技能，条目就一直等待。`archivist memory status` 和 `archivist health` 会显示有多少。
- **逐字不变。** 技能要求逐字保存文本并关闭事实提取模式，但执行这一点的是模型及其记忆工具。
- **删除。** 如果记忆工具不会删除，条目会被推迟，并留在记忆中。 清理只能检查查询时的外部记忆。已经开始的保存可能稍后完成。如果该保存的确认丢失，请在其他转存会话结束后重新检查记忆。
- **存放位置。** 条目最终放在哪里，由智能体的记忆决定。如果智能体连接的是云端记忆，在你回答“是”之后，项目的条目会发送到这个云端。Archivist 不知道记忆把数据存在哪里，也不会去核实。
- **读取。** 后台分析和 `recall` 使用 Archivist 的本地数据。`recall` 的搜索词保留在本地。
- **反向回流。** 其他智能体在记忆中所做的修改，不会回到账本。

## 记忆后来接入或更换的情况

请调用 `memory` 技能。

- **后来才接入。** 如果智能体之前记录的是“没有记忆”，就不会再有提醒。技能会重新检查，找到记忆并询问同意。
- **已更换。** 智能体会发现记忆名称与记录的不同，并再问一次。回答“是”之后，所有条目都会发送到新记忆。旧记忆中的项仍然留在那里，Archivist 不再统计它们。要移除它们，请在更换之前用 `clear` 参数调用 `memory` 技能。
- **已断开。** 智能体找不到记忆，并记录“没有记忆”。已发送条目的记账会保留，以防记忆回来。

## 从直接连接迁移

Archivist 的早期版本会自己连接 OpenViking 和 mem0，且只能从 Claude Code 连接。这部分代码已经不存在。

- 插件在 `/config` 中的字段（记忆系统、地址、密钥和发送到云端的项目列表）以及命令 `/archivist memory sync`、`clear`、`on` 和 `off` 已被移除。`/archivist memory` 现在显示状态。
- 旧版本写入的项仍留在记忆中。如果你希望由代码删除它们，请在更新之前执行 `/archivist memory clear`。
- 更新之后，不再读取 `.archivist/.local/memory-<store>.json` 文件。`archivist memory status` 会用一行提醒：旧版本的项可能还留在记忆中。
- 旧的项带有相同的署名。如果同一份记忆连接到了智能体，技能会找到它们并标记为已保存，而不会写入任何内容。

## 项目设置

在 `.archivist/config.json` 中：

```json
{
  "memory": {
    "enabled": true,
    "project": "auto"
  }
}
```

- **`memory.enabled`**：`false` 会关闭当前工作副本中的转存。此时 `pending` 返回原因和空列表，在 `clear` 之后则返回原因和清理列表。没有提醒行。`allow`、`deny`、`none` 和 `clear` 命令仍然可用，以便回答问题和清理记忆。默认为 `true`：防止在你不知情时转存的是同意。
- **`memory.project`** 设置键和署名中的项目名称。`auto` 取 `origin`，没有远程时使用 `local/<目录名>`。已同意使用的记忆保留原有项目名称，以便查找和移除保存的副本。更改名称时，先清理旧键下的条目，再次授权转存。
- **`enabled: false`** 会整体关闭该项目中的 Archivist，包括向记忆的转存。

---

[← 全部文档](README.md)

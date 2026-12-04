# 隐私与成本

[English](../en/privacy.md) · [Русский](../ru/privacy.md) · **简体中文**

Archivist 保存什么、把什么发送给谁，以及分析的成本：涵盖全部四个平台。

## 要点

- **没有遥测**，所有平台都是如此：Archivist 不会向其作者或第三方发送任何内容。
- **知识保存在项目中**，是普通的 JSONL 和 Markdown 文件。其中哪些进入 git，由你决定。
- **会话数据**（提示词、id、token 消耗、摘要）位于 `.archivist/.local/`，并自动从 git 中排除。在 Claude Code 中，过程日志在分析之前保存在项目之外的插件存储中。
- **用于分析的材料**只发送给你已经在用的模型，而且只通过你的智能体的授权发送。Archivist 没有单独的 API 密钥。
- **发送到外部记忆**的条目只来自 Claude Code：如果 OpenViking 插件已连接到会话，就发送到 OpenViking（默认的 `auto` 模式）；如果你在 `/config` 中选择了 mem0，就发送到那里。只有明确加入的项目，其条目才会发送到 mem0 云端。
- **敏感信息会被遮盖**，但这只能防止意外，并非保证。

## 本机存储的内容

项目中保存的是知识本身：账本、设置、`INDEX.md`、ADR、规则和 skills。这些文件可以提交。对于每个条目，账本保存事实、证据文件的路径以及任务片段的 id。

其余所有内容都位于 `.archivist/.local/`，只保存在本机。第一次向 `.archivist/` 写入时，就会创建包含 `.local/` 一行的 `.archivist/.gitignore`，即使没有运行过 `archivist init`。

| `.archivist/.local/` 中的路径 | 内容 | 平台 |
|---|---|---|
| `reports/` | 每个已分析任务的报告：提示词摘录、会话 id、token 消耗 | 全部 |
| `proposals/` | 等待审核的提议 | 全部 |
| `metrics.jsonl`, `usage.json`, `analyses.jsonl` | 任务指标、条目的使用历史、每次分析运行及其结果和成本 | 全部 |
| `skipped.jsonl` | 被拒绝的提议，避免再次提出同样的新增 | 全部 |
| `procedure-candidates.jsonl` | 只出现过一次的操作序列 | 全部 |
| `baseline.json` | 引入 Archivist 之前的会话指标 | Claude Code |
| `memory-<store>.json` | 从这个项目副本发送到外部记忆的内容 | Claude Code |
| `codex/` | 带哈希 id 的 hooks 事件元数据；启用分析时还有任务摘要；队列和预算 | Codex |
| `opencode/` | 清理后的请求和回复、工具目标、简短的错误信息和指标；队列和预算 | OpenCode |
| `antigravity/` | 事件元数据；启用分析时还有任务摘要；队列和预算 | Antigravity |

任务期间采集的内容：
- **Claude Code**：会话过程日志，包括提示词、智能体的回答（每轮最多 2000 个字符）、工具目标、命令错误、已加载的规则和 token 消耗。
- **Codex**：未启用分析时，只保存事件元数据。启用分析后，还会保存有限的摘要：请求、最终回复、工具目标和简短的错误信息。不保存对话记录、补丁和完整的工具结果。
- **OpenCode**：主会话中清理后的请求和回复、工具目标、简短的错误信息和指标。不采集已读取文件的内容、补丁和模型的推理过程。
- **Antigravity**：未启用分析时，只保存事件元数据。启用分析后，还会保存摘要；在 `Stop` 时，只从对话记录中截取智能体最后一条回复的简短片段。

项目之外：
- **Claude Code** 在插件存储（位于 Claude Code 的设置目录下）中保存当天的分析消耗、mod 日志，以及尚未分析的任务的过程日志：未经遮盖的提示词、智能体的回答（每轮最多 2000 个字符）和工具目标。任务的过程日志在分析完成或三次尝试失败后删除。插件的个人设置在 `/config` 中配置，mem0 密钥保存在系统钥匙串中。
- **Antigravity** 在 `~/.gemini/antigravity/archivist-state.json` 中保存面板的项目列表（最多 30 个）、最近使用的项目，以及最近 200 个对话各自对应的项目目录；对话 id 未经哈希处理。即使分析已关闭或设置了 `"enabled": false`，每个 hooks 事件也会更新这个文件。

Codex 的事件目前还没有轮转机制：请留意 `.archivist/.local/codex/` 的大小。

## 发送给模型的内容

| 平台 | 时机 | 模型收到的内容 | 经由 |
|---|---|---|---|
| Claude Code | 非琐碎任务结束、会话空闲之后 | reflect：基于会话自身上下文的简短问题，或任务摘要；curate：reflect 的笔记、任务信号、最相关的账本条目，以及从外部记忆中找到的内容（如已启用） | Claude Code 会话的授权 |
| Codex | 仅在 `codex.enabled` 处于启用状态时 | 清理后的任务摘要和相关条目 | 使用 Codex CLI 授权的隔离 `codex exec` |
| OpenCode | 默认进行，只要 `opencode.enabled` 处于启用状态 | 清理后的任务摘要和相关条目 | OpenCode 中配置的模型提供商 |
| Antigravity | 仅在 `antigravity.enabled` 处于启用状态时 | 清理后的任务摘要和相关条目 | 已授权的 `agy` CLI |

- 琐碎任务不会调用模型。在 Codex、OpenCode 和 Antigravity 中，没有请求文本的任务也不会调用模型。
- Archivist 在本地把提议与项目文档（`README.md`、`AGENTS.md`、`CLAUDE.md`、`.claude/CLAUDE.md`、`CLAUDE.local.md`）比对，以免重复文档内容。这些文件不会传给模型。
- 面板在本地运行，不调用模型。

## 外部记忆

只有 Claude Code 使用外部记忆。外部记忆收到的是清理后的条目和搜索查询，不包括报告和指标：
- 只有你通过 `/archivist memory on` 命令或在 `/config` 中加入的项目，其条目和查询才会发送到 mem0 云端。
- OpenViking 和自建 mem0 服务器会收到所有项目：它们是你自己的存储。
- 自建 mem0 服务器通过 OpenAI 或 Gemini 计算 embedding，因此条目和查询的文本也会发送到那里。OpenViking 用其设置中的提供商计算查询的 embedding。
- 在 `/config` 中选择 `off`，或在项目中设置 `memory.enabled: false`，即可关闭同步和读取。

具体发送什么、发送到哪里，见[外部记忆](memory.md#发送到记忆的内容)页面。

## 敏感信息与排除的文件

采集到的命令和摘要、发送给模型的笔记以及条目正文中的敏感信息都会被遮盖。在 Claude Code 中，过程日志里的提示词不做遮盖，后续纠正提示词的片段（最多 200 个字符）会原样传给分析模型。遮盖的对象包括：
- API 密钥和令牌；
- 赋值语句中的密码；
- 私钥；
- URL 中的密码。

分析新增的条目如果需要遮盖，会进入审核。手动添加或修改的条目，以及对现有条目的更新，会在遮盖后直接写入。

遮盖只能防止意外，并非保证：形式不寻常的较短敏感信息会漏过。不要把敏感信息粘贴到提示词中，提交前请检查 `.archivist/` 中的改动。如果本应被模式拦住的敏感信息进入了账本、规则、模型或外部记忆，请作为漏洞报告，见 [SECURITY.md](../../SECURITY.md#简体中文)。

`privacy.excludePaths` 列出既不进入账本、也不作为条目证据的文件。在 Codex、OpenCode 和 Antigravity 中，它们不会发送给模型；在 Claude Code 中，用于分析的笔记可能提到它们。默认包括 `.env*`、`**/.env*`、`**/secrets/**`、`**/*.pem`、`**/*.key` 和 `**/id_rsa*`。各平台如何应用这个列表：
- Claude Code 记录涉及这些文件的工具事件时不带目标：过程日志中只保留工具名。提到这些文件的 Bash 命令会保留在过程日志中，但其中的敏感信息会被遮盖。用于分析的笔记取自会话本身，因此这类文件的路径可能进入模型；通过 `fork` 进行 reflect 时，对其内容的转述也可能进入模型。
- Codex、OpenCode 和 Antigravity 会从摘要中丢弃所有提到被排除路径的行。
- 与项目文档比对时，不会读取被排除的文件。

## 成本

Archivist 没有单独的 API 密钥。分析调用会消耗你账号的额度，或按提供商的价格计费：
- Claude Code：通过会话本身的授权；
- Codex：通过已安装的 Codex CLI 的授权；
- OpenCode：通过其中配置的模型提供商；
- Antigravity：通过已安装的 `agy` CLI 的授权。

各平台的具体情况：
- **Claude Code**：分析在非琐碎任务之后启动。`fork` 读取会话已缓存的上下文，因此计费的是缓存读取和一个简短的回答，然后是在 haiku 上进行的 curate。每个步骤的消耗都写在报告中。报告模式 `rewake` 还会让模型多进行简短的一轮。
- **Codex 和 Antigravity**：分析默认关闭，不会调用模型。启用后，每个项目每天最多尝试 20 次。
- **OpenCode**：分析默认启用，消耗按文本长度估算。可以用 `/archivist analysis disable` 命令或配置项 `opencode.enabled: false` 关闭分析。

每日限额和 token 预留见[分析预算](configuration.md#分析预算)。

---

[← 全部文档](README.md)

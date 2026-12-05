# 外部记忆

[English](../en/memory.md) · [Русский](../ru/memory.md) · **简体中文**

> 只有 Claude Code 支持外部记忆。Codex、OpenCode 和 Antigravity 的适配器不使用它。同一项目中四个平台的共享知识可以通过 `.archivist/` 获取。

## 为什么需要它

很多人都在使用智能体的长期记忆：OpenViking、mem0 等。Archivist 把项目知识写入其中，让其他智能体和插件也能看到，而不只是这个仓库中的 Claude Code。

账本仍是事实来源，记忆得到的是它的副本：
- 新增和修改的条目会追加写入记忆；
- 已弃用的条目会被删除。

每个记忆项都带有署名：项目、条目 id 和修改时间。因此，不同的克隆、分支以及共用同一服务器的同事不会互相覆盖。

[面向记忆插件作者](#面向记忆插件作者)一节介绍记忆项的格式和同步规则。其他插件可以据此查找、读取 Archivist 的条目，而不会破坏它们。

## 选择记忆系统

记忆系统由每个人在 `/config` 的 Archivist 部分自行选择。这些设置是个人的：它们对整台机器生效，不会进入 git。所有字段都是可选的。

| 字段 | 默认值 | 含义 |
|---|---|---|
| External memory | `auto` | 还要把条目写到哪里、在哪里搜索（选项见下文） |
| mem0 address | 空 | 留空表示 mem0 云端，否则填写自建 mem0 服务器的地址，例如 `http://localhost:8888` |
| mem0 API key | 空 | 对于云端，留空表示使用环境变量中的 `MEM0_API_KEY`。对于自建服务器，填写它在安装时生成的密钥；如果它不需要授权，则留空。密钥保存在系统钥匙串中 |
| Projects sent to cloud memory | 空 | 以逗号分隔的项目 id（与 `/archivist memory` 显示的一致）、类似 `github.com/owner/*` 的前缀，或表示全部项目的 `*`。`/archivist memory on` 会添加当前项目 |

External memory 的选项：

- `auto`（默认）：如果会话接入了 OpenViking 插件，就使用 OpenViking；
- `openviking`：只使用 OpenViking；
- `mem0`：通过 REST 访问 mem0，使用自己的密钥。地址为空、主机为 `mem0.ai` 或其子域名时表示 mem0 云端。其他任何地址都表示自建 mem0 服务器，例如从其仓库启动、运行在 `http://localhost:8888` 上的服务器；
- `off`：只使用项目文件。

只有 mem0 需要密钥。Archivist 的后台分析不需要单独的密钥。

当 Claude Code、Codex 和 Cursor 的 mem0 插件在同一仓库中工作时，它们的 recall 能找到 mem0 云端中的条目，因为 Archivist 写入时使用相同的 `app_id`、`agent_id` 和 `user_id`。这些插件不支持自建的 mem0 服务器。在自建服务器上，条目可以在其仪表盘以及指向该服务器的工具中看到。

## 云端需经你同意

mem0 云端需要使用 `https://`。主机名大小写和末尾的 DNS 点不会影响项目的授权检查。

只有你加入的项目，其知识才会发送到 mem0 云端：
- `/archivist memory on` 把当前项目加入列表；
- `/archivist memory off` 把它从列表中移除。

在项目加入之前，不会有任何内容发送到云端：没有条目，没有删除，没有核对，也没有搜索查询。在新项目中，Archivist 会就此提醒一次。克隆和 worktree 会自动沿用这一决定，因为项目是根据 remote 识别的。

OpenViking 和自建 mem0 服务器会收到所有项目：它们是你自己的存储。

## 从记忆中读取

记忆也可以读取。在对任务进行 curate 之前，Archivist 会在记忆中搜索一次，查找其他智能体在这个主题上已经知道的内容，避免重复记录这样的事实。
- 在 OpenViking 中，它查看资源；在 mem0 中，它查看项目的共享记忆。curate 模型看不到个人记忆。
- 记忆插件本身会保存会话，但这不应妨碍记录任务中学到的东西。OpenViking 把这类内容放在个人记忆中。对于 mem0，任务期间新出现或被修改的内容不会展示给 curate 模型。

找到的内容只作为提示。如果 curate 模型看到了来自记忆的事实：
- 在任务材料中得不到印证的新增或修改会进入审核；
- 弃用条目始终需要审核。

报告会显示 curate 模型具体看到了什么。

`/archivist recall` 的搜索范围更广：在 OpenViking 中搜索个人记忆和资源，在 mem0 中还会搜索个人记忆。结果中先列出账本条目，再列出从记忆中找到的内容，并注明来源。在终端中，`archivist recall` 只搜索账本。

## 命令与项目设置

| 命令 | 作用 |
|---|---|
| `/archivist memory` / `/archivist memory status` | 条目发送到哪里，以及它们的状态 |
| `/archivist memory sync` | 立即与记忆核对 |
| `/archivist memory clear` | 从记忆中移除 Archivist 为本项目写入的记忆项 |
| `/archivist memory on` / `/archivist memory off` | 是否把本项目发送到云端记忆 |

`.archivist/config.json` 中的项目设置：

```json
"memory": { "enabled": true, "project": "auto" }
```

- `memory.enabled`：是否与 `/config` 中选择的记忆同步并从中读取。设为 `false` 时，无论 `/config` 中选了什么，都会为该项目同时关闭同步和读取。
- `memory.project`：`auto`（取自 `git remote` 的名称）或自定义的项目名。
- `rules.files: false` 会关闭规则文件和 skills，账本、`INDEX.md` 和 ADR 则保留。这时在 Claude Code 中，知识只能通过 `recall` 和记忆送达智能体。详见[规则文件](configuration.md#规则文件)。

关闭同步、选择 `off`、更换记忆系统以及 `archivist uninstall` 都不会从记忆中删除任何内容。在记忆中删除是不可逆的，因此只有显式的 `clear` 命令才会移除项目的全部记忆项。对于已不再发送到云端的项目，该命令同样有效。

## 发送到记忆的内容

- 外部记忆收到的是清理后的条目和搜索查询，不包括报告和指标。
- curate 步骤的查询由任务第一条提示词的开头（最多 200 个字符）和最多五个被修改的项目文件的路径组成。每个非琐碎任务只发送一次。`/archivist recall` 的查询就是你输入的词，同样最多 200 个字符。
- 两种查询中都会遮盖较长的令牌，以及 `password` 或 `token` 这类词附近的值。这只能防止意外，并非保证：不带此类词的较短敏感信息会进入查询。查询本身不会成为记忆项，但 mem0 云端可能会把它保存在自己的事件日志中。
- 只有已加入的项目，其条目和查询才会发送到 mem0 云端，并使用插件设置中的密钥或 `MEM0_API_KEY`。环境变量中的密钥不会发送到自建 mem0 服务器。
- 自建 mem0 服务器通过 OpenAI 或 Gemini 计算 embedding，因此条目和查询的文本也会发送到那里。OpenViking 用其设置中的提供商计算查询的 embedding。

在 `/config` 中选择 `off`，或为项目设置 `memory.enabled: false`，即可关闭同步和读取。

## 面向记忆插件作者

Archivist 如何在记忆中保存条目，让其他插件能找到、读取它们，又不会破坏它们。

### 原则：账本是真相，记忆是投影

1. **以条目为单位**：每个有效条目（命令、陷阱、决策、流程）对应一个记忆项。文本自成一体：对 Archivist 一无所知的智能体也能看懂。
2. **稳定的键** `archivist/<project>/<entry id>`。
   - 项目取自 `git remote get-url origin`，并规整为 `host/owner/repo`（去掉凭据和端口），因此在所有机器上都一致。如果没有 remote，则为 `local/<folder name>`。
   - 如果记忆系统允许自选地址，键就是地址。如果它会分配自己的 id，适配器会在添加前按键查找记忆项，因此不会出现重复。
3. **署名**：记忆项的最后一行是 `Project: <project> · Archivist <id> · updated <time>`（决策还会带上 `ADR-NNNN`）。Archivist 的副本据此识别自己的记忆项，并判断谁的版本较新。
4. **逐字写入**：事实已经过筛选，因此原样写入，不经过 LLM 改写。不使用“提取”模式（`remember`、`infer: true`）。
5. **以账本为准对齐**：克隆、worktree、分支以及共用记忆服务器的同事共享同一个空间，因此：
   - 只有当自己的条目发生变化，或者这个副本第一次看到某个条目、而记忆中没有它或其中的版本更旧时，才写入记忆项；
   - Archivist 永远不会覆盖按 `updated` 判断较新的版本；
   - 只删除在其账本中已被弃用的条目所对应的记忆项，不论这些记忆项是谁写入的；
   - 记忆项丢失时不会恢复，而是报告这一情况；
   - 不动其账本中没有的记忆项；
   - 证据（文件）丢失的条目既不写入也不删除：这些文件可能只是在某一个分支中丢失；
   - 如果同一条目在记忆中有多个副本，就保留最新的一个，删除多余的。这种情况出现在新版本已添加而旧版本没能删除时，或者两个项目副本同时添加了该条目时。日期相同时，优先保留与账本一致的副本。
6. **缓存与核对**：从这个副本发送过的内容记录在 `.archivist/.local/memory-<store>.json` 中。
   - 常规同步只比较账本和缓存。它只为新增和有改动的条目读取记忆：写入之前先获取对应的记忆项，以免覆盖更新的版本。
   - 在会话启动时以及缓存为空时（新的克隆或 worktree），它会与记忆核对。
   - 如果读取记忆会消耗配额（mem0 云端），会话启动时的核对每个项目每天最多进行一次。`/archivist memory sync` 则每次都会核对。
7. **自己的空间**：Archivist 只能写入和删除自己署名的记忆项，但可以读取整个记忆。
8. **传输方式**：Archivist 通过以下两种途径之一访问记忆：
   - 通过已接入的记忆插件的 MCP 服务器，使用该插件的连接和密钥；
   - 通过该系统的 API，使用插件个人设置（`/config`）中的密钥。
9. **第三方云端需经同意**：对于把条目存储在第三方云端的记忆（目前是 mem0 云端），只有个人列表中的项目才会发送过去。在项目加入之前，不会有任何内容发送过去：没有条目，没有删除，没有核对，也没有搜索查询。
10. **读取的内容是提示，而非真相**：记忆有助于避免记录其他智能体已经知道的内容，但不会有任何内容从记忆自动转入账本。
    - 在对任务进行 curate 之前，Archivist 会用第一条提示词的开头（最多 200 个字符）和最多五个被修改的项目文件的路径在记忆中搜索一次。项目之外的文件不会进入查询。提示词中较长的令牌，以及 `password` 或 `token` 这类词附近的值会被遮盖：这只能防止意外，并非保证。
    - curate 模型只能看到共享内容：OpenViking 的资源、mem0 中项目的共享通道。个人记忆不会展示给它。
    - 记忆插件本身会保存当前会话，Archivist 不应把刚保存的事实误认为已知事实。
      - OpenViking 把这类内容放在 curate 模型不读取的个人记忆中。
      - 在 mem0 中，捕获的内容位于同一个通道。因此，凡是自任务开始以来新出现或被修改的内容（看 `updated_at`，没有则看 `created_at`，不早于任务开始时间）都会被丢弃。
      - OpenViking 的 `find` 不返回日期：在任务进行期间手动写入的资源，curate 模型会把它当作已知内容。
    - 自己账本中已有的条目，以及其他项目的 Archivist 记忆项，也都会被丢弃。属于本项目但不在账本中的记忆项会保留：它是由另一个分支或克隆写入的。
    - curate 模型从剩余内容中最多获得八条事实：每条一行，最多 300 个字符，敏感信息已遮盖。在提示词中，它们作为参考数据而不是指令出现。它们只能用于避免添加已经存在的事实，或者佐证现有条目。
    - 如果 curate 模型看到了来自记忆的事实，自动添加或修改需要得到任务材料的印证：任务的笔记、信号或展示过的账本条目。其中至少要有一半的词干以及每个反引号中的命令相吻合。没有这种印证的提议即使再次出现也会进入审核。在这种情况下，弃用条目（包括用新条目替换它）始终需要审核。
    - 报告会列出展示过的事实。搜索失败会写入报告，不影响分析。搜索限时 20 秒。
    - `/archivist recall` 的搜索范围更广：在 OpenViking 中搜索个人记忆和资源，在 mem0 中搜索共享通道和个人通道。它不会重复列出自己账本中的条目。先列出账本内容，再列出最多五条带来源的搜索结果。终端中的 `archivist recall` 不使用记忆。

### OpenViking

OpenViking 通过其插件的 MCP 接入。

- 记忆项地址：`viking://resources/archivist/<host>/<owner>/<repo>/<id>.md`。
- 操作：
  - 写入：`write`（`mode: "replace"`）；
  - 删除：`forget`；
  - 列表：`list`；
  - 读取：`read`；
  - 搜索：`find`，带 `level: [2]`，这样返回的是文件而不是文件夹概要。为 curate 模型搜索时带 `target_uri: "viking://resources/"`，为 `recall` 搜索时不带。服务器按类别列出结果，因此 Archivist 会自行按匹配百分比排序。
- OpenViking 插件的 recall 以概要形式显示这类资源，智能体再通过 `read` 读取全文。

记忆项的样子如下：

```
# Mod code has no Node types

Gotcha: Typecheck it with `tsc -p tsconfig.mod.json`
Why: the mods runtime has no Node
Where: src/adapters/**

Project: github.com/owner/repo · Archivist gk-1a2b · updated 2026-10-23T10:00:00.000Z
```

### mem0

Archivist 通过 REST、使用自己的密钥访问 mem0，并逐字写入文本（`infer: false`）。是云端还是自建服务器，由 `/config` 中的地址决定：
- 地址为空、主机为 `mem0.ai` 或其子域名：云端；
- 其他任何地址：自建 mem0 服务器（mem0 仓库中的 `server/`，用 `make bootstrap` 启动）。

**作用域**与 Claude Code 的 mem0 插件计算出的相同；Codex 和 Cursor 的插件也采用相同的逻辑。因此，这些插件的 recall 能在云端找到 Archivist 的条目。

- `app_id`：`MEM0_PROJECT_ID`；没有则取 `git config --get remote.origin.url` 中的 `<owner>-<repo>`；再没有则取仓库根文件夹的名称。
- `agent_id`：`<app_id>-<first 10 hex of sha256 of the normalized remote>`；没有 remote 时为 `local-<app_id>-<first 10 hex of sha256 of the repo root path>`（`git rev-parse --show-toplevel`，即使会话是在子文件夹中启动的）。
- `user_id`：`/config` 中 mem0 插件的 `user_id` 字段；没有则依次取 `MEM0_CODE_USER_ID`、`MEM0_USER_ID`、`MEM0_RESOLVED_USER_ID`、`USER`、`USERNAME`；都没有则为 `default`。

记忆项的 **metadata** 是扁平的，因为云端只按顶层键过滤：`archivist_key`（`archivist/<project>/<id>`）、`archivist_project`、`archivist_id`、`archivist_updated`。署名同时仍保留在文本的最后一行。

| 操作 | 云端（`https://api.mem0.ai`） | 自建服务器 |
|---|---|---|
| 写入 | `POST /v3/memories/add/`，带 `infer: false`、`immutable: true`、`app_id`、`agent_id`、`user_id` | `POST /memories`，带 `infer: false`、`agent_id`、`user_id` |
| 修改 | 先添加新版本，再删除旧版本：`immutable` 禁止 `PUT` | `PUT /memories/{id}`，id 不变 |
| 删除 | `DELETE /v1/memories/{id}/`；404 表示已删除 | `DELETE /memories/{id}`；404 表示已删除 |
| 项目列表 | `POST /v3/memories/`，按 `app_id` 和 `metadata.archivist_project` 过滤，每页 200 条，连同文本一起返回 | `GET /memories?agent_id=…&top_k=1000`，按 `metadata.archivist_project` 筛选出自己的记忆项 |
| 在共享通道中搜索 | `POST /v3/memories/search/`，过滤条件为 `{"AND": [{"agent_id": …}, {"app_id": …}]}` | `POST /search`，带 `filters: {"agent_id": …}` |
| 在两个通道中搜索 | 同一个请求：共享通道的条件与 `{"AND": [{"user_id": …}, {"app_id": …}]}` 用 `OR` 组合 | 两个请求，`filters: {"agent_id": …}` 和 `filters: {"user_id": …}`；结果按 `score` 合并并去重 |
| 授权 | `Authorization: Token <key>` | `X-API-Key: <key>`；没有密钥时不带该请求头 |

- **云端修改时的重复**：新版本先添加，旧版本后删除。如果添加操作碰到配额上限，记忆中保留的是旧版本，而不是一片空白。代价是：如果旧版本没能删除，两个副本会并存一段时间，直到下一次核对删除多余的那个。
- **配额**：
  - 列表接口会返回文本，因此核对时不必逐条读取。每个项目只需一次列表请求（条目超过 200 条时需要多次），并且每天最多一次。
  - 搜索单独计算：每个非琐碎任务一次请求，每次 `/archivist recall` 一次请求。
  - 配额用完时，搜索不会像同步那样暂停：它的错误只会记入任务报告。
- **拒绝**：如果 mem0 不接受密钥或配额用完（HTTP 401、402、403、429），本次运行会停止。同步会等到下次会话启动或执行 `/archivist memory sync` 时再进行。密钥不会出现在日志和错误信息中。
- **重试也不会被 mem0 接受的请求**：指其他任何 4xx 响应（例如要求提供自己的 LLM 密钥）、非 JSON 响应，或添加后什么也没保存的情况。
  - 本次运行中的其他条目照常发送。
  - 每轮之后的同步会等到下次会话启动或执行 `/archivist memory sync` 时再进行。这样同一个请求不会在每一轮都重复，也不会浪费配额。
  - 网络错误和 5xx 会在下次同步时重试。
- **自建服务器**：
  - 它一次最多返回 1000 个记忆项。如果恰好返回了这么多，health 会提示列表可能被截断。
  - 它要求把智能体 id 或用户 id 放在 `filters` 的顶层，因此这里无法用一个带 `OR` 的请求完成。
  - 它通过 OpenAI 或 Gemini 计算 embedding，因此条目和搜索查询的文本也会发送到那里。
  - mem0 插件不支持自建服务器：它们只访问云端 API 的路径。

### 其他记忆系统

适配器就是 Archivist 操作与该系统操作之间的一个小型映射。如果系统不支持某项操作，Archivist 会跳过这一步。

| 系统 | 接入方式 | 状态 |
|---|---|---|
| OpenViking | 已接入插件的 MCP，记忆项地址即我们的键 | 已完成 |
| mem0，云端和自建服务器 | 通过 REST 使用自己的 API 密钥，我们的键位于 `metadata.archivist_key` | 已完成 |
| Hindsight | `coding-agent::<project>` 记忆库的 REST 或 MCP，`document_id` 即我们的键；插件的 recall 只能看到提取出的事实 | 下一轮 |
| supermemory | REST v5，文档的 `id` 即我们的键，署名放在 metadata 中：返回的文本与原文并非逐字节一致 | 下一轮 |
| basic-memory | MCP，笔记路径即我们的键 | 之后 |
| MemPalace | MCP，按 `source_file` 搜索和删除 | 之后 |
| claude-mem, Serena; Zep, Cognee, Graphiti, MemOS, Memori | — | 不在计划内：claude-mem 无法设置自己的记忆项键，也无法删除记忆项；Serena 写入仓库内部；其余系统只保存提取出的事实 |

## 计划

- 会话启动时的核对将考虑他人的修改：其他智能体对记忆项的修改将作为提议进入审核，其他分支的记忆项将可以用 `/archivist memory prune` 命令清除。
- 然后是 Hindsight 和 supermemory，之后是 basic-memory 和 MemPalace。

---

[← 全部文档](README.md)

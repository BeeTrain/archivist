# Archivist 的工作原理

[English](../en/how-it-works.md) · [Русский](../ru/how-it-works.md) · **简体中文**

这里介绍所有平台通用的内容：
- Archivist 保存哪些知识；
- 条目如何进入规则，又如何从规则中移出；
- 项目中会出现哪些文件；
- 知识如何送达智能体。

各平台的特性见对应的页面。

## 记录哪些内容

Archivist 保存四种类型的条目：

| 类型 | 说明 | 示例 |
|---|---|---|
| 命令（`command`） | 准确的构建、测试、lint 或运行命令，否则智能体就得自己去摸索 | “mod 的类型检查：`npx tsc --noEmit -p tsconfig.mod.json`” |
| 陷阱（`gotcha`） | 项目中不明显的行为，智能体已经在上面栽过跟头 | “构建产物存放在 git 中：如果 bundle 过时，CI 会失败” |
| 决策（`decision`） | 已经做出的决策，附带原因和被否决的方案 | “账本只追加写入”，附带原因 |
| 流程（`procedure`） | 重复出现的操作序列，例如发布或迁移 | “发布版本：版本号、标签、CI、更新” |

条目有标题和正文，决策还另有原因。写入账本的有：
- 事实本身；
- 代码中的证据，即条目所依据的文件；
- 条目所出自的任务片段的 id。

条目的去向：
- 未绑定路径的命令、陷阱和决策会进入 `core.md`，智能体在会话开始时获得它。决策在其中只写标题和第一句话，完整内容和原因写在 ADR `.archivist/decisions/ADR-NNNN-*.md` 中。
- 条目可以绑定到路径（`paths`）。这样它不会进入 `core.md`，而是进入这部分代码的规则。
- 流程会变成 skills。
- `.archivist/INDEX.md` 列出所有有效条目，每个条目一行。

Archivist 不写代码库概览，也不复述文档：这些内容不会让智能体更快，还会让每个会话都更贵（[原因](../../PLAN.md#13-эмпирика-что-реально-экономит-ресурсы)（俄语））。只记录智能体无法从文件中快速获知的事实。

## 生命周期

1. **采集**：任务进行期间，插件在不调用模型的情况下采集材料。在 Claude Code 中是会话过程日志，在 Codex、OpenCode 和 Antigravity 中是清理后的任务摘要。具体采集哪些内容，见各平台页面。
2. **空闲**：会话空闲下来后，任务即视为结束。空闲时长由配置项 `analyzer.idleSeconds` 设定，默认 90 秒。新消息会推迟分析。
3. **信号**：确定性代码统计损耗信号：
   - 首次编辑前的读取；
   - 重复读取；
   - 先失败后修正的命令；
   - 用户的纠正。

   琐碎的任务直接跳过，不调用模型。如果任务的工具调用少于 `analyzer.minToolCalls`（5）次，并且没有编辑、没有失败的命令，也没有用户纠正，就算琐碎任务。大多数任务本就不应产生任何内容。
4. **分析**：模型提出对条目的修改：
   - `add`：新条目；
   - `update`：完善条目；
   - `reinforce`：确认条目派上了用场；
   - `deprecate`：弃用条目。

   在 Claude Code 中，分析调用模型两次：reflect 和 curate。在 Codex、OpenCode 和 Antigravity 中，则是基于摘要的一次调用。
5. **校验（validate）**：通用的确定性代码会：
   - 丢弃与账本条目重复的内容，以及 `README.md`、`AGENTS.md`、`CLAUDE.md`、`.claude/CLAUDE.md`、`CLAUDE.local.md` 和 `README.md` 链接的指南中已记录的事实（最多检查 `docs/` 及其直接子目录下的 24 个 Markdown 文件）；
   - 不再提出你已经拒绝过的新增；
   - 检查对项目文件的引用，并丢弃被排除的路径（`privacy.excludePaths`）；
   - 遮盖敏感信息，并截断过长的文本；
   - 决定哪些立即应用、哪些送交[审核](#审核提议)。
6. **账本**：已应用的内容追加写入 `.archivist/ledger.jsonl`。账本只追加写入：修改、确认和弃用都记为新行，旧行不会改动。
7. **视图**：根据账本重新生成 `INDEX.md`、ADR 以及平台的规则和 skills。不要手动修改它们：下次渲染时，改动会被覆盖。
8. **下一个会话**：智能体获得条目，见[智能体如何获取知识](#智能体如何获取知识)。

只有当操作序列重复出现时，才会提出流程。第一次出现时，分析只把它记为候选。来自分析的流程始终需要经过审核，即使把 `procedure` 加入 `apply.autoTypes` 也是如此。

条目的状态：
- **有效**：进入规则。
- **失效（stale）**：所有证据文件都被删除或重命名。条目会在 `INDEX.md` 中标出，在至少一个文件恢复或条目更新之前不会进入规则。
- **已弃用**：执行 `deprecate` 之后。条目连同原因保留在账本中，但会从规则和 `INDEX.md` 中消失。

## 项目中出现的文件

```
.archivist/
  ledger.jsonl                 操作账本，事实来源（只追加写入）
  config.json                  项目设置
  INDEX.md                     每个条目一行
  decisions/ADR-NNNN-*.md      ADR 格式的决策
  codex/rules/                 Codex 的规则
  opencode/rules/              OpenCode 的规则
  antigravity/rules/           Antigravity 的规则
  .gitignore                   把 .local/ 排除在 git 之外
  .local/                      只保存在本机
.claude/rules/archivist/       Claude Code 的规则：core.md 和特定代码区域的规则文件
.claude/skills/archivist-*/    Claude Code 的流程
.agents/skills/archivist-*/    Codex 和 Antigravity 的流程
.opencode/skills/archivist-*/  OpenCode 的流程
```

| 路径 | 由谁写入 | Git |
|---|---|---|
| `.archivist/ledger.jsonl` | `init`、`add`、`edit`、`deprecate`、`apply`、`gc --apply`；在 Claude Code 中，分析免审核直接应用条目时也会写入 | 可以提交 |
| `.archivist/config.json` | `init`；Codex、OpenCode 和 Antigravity 中的 `analysis enable` 和 `disable`；在 Antigravity 面板中初始化 | 可以提交 |
| `.archivist/INDEX.md`, `.archivist/decisions/` | 任意平台上的渲染 | 可以提交 |
| `.archivist/.gitignore` | 任意平台第一次写入 `.archivist/` 时，即使没有执行 `init` | 可以提交 |
| `.claude/rules/archivist/`, `.claude/skills/archivist-*/` | Claude Code | 可以提交 |
| `.archivist/codex/rules/`, `.agents/skills/archivist-*/` | Codex：在 `SessionStart` 时以及通过 CLI | 可以提交 |
| `.archivist/opencode/rules/`, `.opencode/skills/archivist-*/` | OpenCode | 可以提交 |
| `.archivist/antigravity/rules/`, `.agents/skills/archivist-*/` | Antigravity：在 `SessionStart` 时、通过 CLI 和通过面板 | 可以提交 |
| `.archivist/.local/` | 所有平台的分析、审核、指标、采集和队列 | 已从 git 中排除 |

`.local/` 中有哪些内容，见[隐私与成本](privacy.md#本机存储的内容)页面。

项目之外：
- Claude Code 把当天的分析消耗、mod 日志和尚未分析的任务的过程日志保存在插件存储中，位于 Claude Code 的设置目录下。
- Antigravity 把面板的项目列表和最近对话对应的项目目录保存在 `~/.gemini/antigravity/archivist-state.json` 中。

Archivist 不会修改 `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、根目录的 `.gitignore` 以及智能体本身的设置。

即使没有运行 `archivist init`，`.archivist/` 也可能出现：
- Claude Code 在任何项目中都会从第一个被分析的任务开始写入。
- Codex 会在插件运行的任何仓库中写入。Hooks 保存事件元数据，`SessionStart` 则写入 `INDEX.md` 和 `core.md`，即使账本为空。
- Antigravity 写入事件元数据，而规则只在账本中有条目时才写入。
- OpenCode 只在账本已存在时写入规则，任务摘要则只在分析启用期间写入。

如果不想让 Archivist 分析某个项目中的任务，请在 `.archivist/config.json` 中设置 `"enabled": false`。已生成的规则仍会保留，Claude Code 也会继续记录过程日志，直到下一次会话开始。

## 智能体如何获取知识

| 平台 | 会话开始时 | 特定代码区域的条目 | 流程 |
|---|---|---|---|
| Claude Code | Claude Code 自行加载 `.claude/rules/archivist/core.md` | 带 `paths:` 的规则文件在智能体处理相应文件时加载 | `.claude/skills/` 中的 skills |
| Codex | `SessionStart` hook 把 core 传给智能体 | `recall` 技能 | `.agents/skills/` 中的 skills |
| OpenCode | 每次请求模型前注入 core | 同时注入针对所涉文件挑选的规则，不超过 `budgets.pathFileChars` | `.opencode/skills/` 中的 skills |
| Antigravity | 账本不为空时，`SessionStart` hook 通过 `injectSteps` 注入 core | `archivist-recall` 技能 | `.agents/skills/` 中的 skills |

- 在所有平台上，智能体都可以自行搜索账本：`archivist recall <words>`、recall 技能或 `/archivist recall`。生成的 core 会提示它在探索之前先这样做。
- core 受 `budgets.coreLines` 和 `budgets.coreChars` 限制：60 行、6000 个字符。
  - 如果条目放不下，就按使用历史保留最有用的条目。同等情况下，命令排在陷阱之前，陷阱排在决策之前。
  - 其余条目列在 `INDEX.md` 中，core 末尾会注明有多少条。
- 使用历史主要在 Claude Code 中积累。其他平台上几乎没有使用历史，顺序由条目的类型和新旧程度决定。

## 审核提议

提议是分析没有自行应用的变更。它在 `.archivist/.local/proposals/` 中等待处理。每个项目副本都有自己的队列，该副本上的所有平台共用这一队列。

哪些内容会进入审核：
- 在 Claude Code 中：分析器没有自动应用的内容，包括置信度不足的事实、流程、含有已遮盖敏感信息的条目，以及需要你同意的变更。阈值由 `apply.autoConfidence` 和 `apply.autoTypes` 决定。
- 在 Codex、OpenCode 和 Antigravity 中：所有分析结果，包括对条目的更新和确认。

处理队列不是必需的，也不需要逐一研究每个技术性提议：

- **triage 技能**：Claude Code 中为 `/archivist:triage`，Codex 中为 `triage`，OpenCode 和 Antigravity 中为 `archivist-triage`。智能体对照代码核实命令和陷阱，并自行处理。只有决策和删除才会询问你，每项用一行通俗的话说明。
- **手动处理**：Claude Code 和 OpenCode 的 `/archivist` 中有 `review`、`apply` 和 `skip` 命令，任何平台上都可以通过 [CLI](cli.md) 使用它们。OpenCode 和 Antigravity 的面板为此提供了“Принять”（接受）和“Отклонить”（拒绝）按钮。Codex 面板和 CLI 的 Web 面板只显示队列。
- **在 Claude Code 中，重复即确认**：如果在第一个提议仍在等待时，同一命令或陷阱再次被提出，它会被自动记录。决策和删除不会这样应用。在 Codex、OpenCode 和 Antigravity 中，重复的提议同样要等待审核。
- **有效期**：未处理的提议会在 14 天或 20 个已分析任务后删除（`review.expireDays`、`review.expireTasks`）。期限在分析运行时检查。在 Claude Code 中，未调用模型就被跳过的琐碎任务也计入。重要的事实可能会再次出现。

`apply` 会按原样记录提议，不考虑置信度阈值。`skip` 会拒绝提议。被拒绝的新增会被记住，措辞相近的条目不会再被提出。被拒绝的修改和删除可能会再次出现。

## 自检与维护

- **写入前校验**：即[生命周期](#生命周期)中的 validate 步骤。
- **失效条目**：如果条目的所有证据文件都被删除或重命名，条目会在 `INDEX.md` 中标记为 stale。在至少一个文件恢复或条目更新之前，它不会进入规则。
- **Claude Code 中的自我纠正**：如果智能体至少在两个任务中反馈某个条目造成了误导，而且这类反馈多于正面反馈，分析会提议弃用它。由人来决定：删除知识比添加知识风险更大。
- **指标**：
  - Claude Code 度量每个任务，统计条目的使用情况，并将任务与 baseline 对比，见[指标与诊断](claude-code.md#指标与诊断)。
  - 在 Codex 和 Antigravity 中，`collection` 和 `archivist-collection` 技能显示事件投递情况和分析状态。
  - 在 OpenCode 中，可以在面板中或通过 `analysis status` 查看分析状态。

所有平台都提供维护命令：

| 命令 | 作用 |
|---|---|
| `lint` | 查找重复和矛盾、stale 条目、缺少原因的决策、被判定为误导多于帮助的条目以及超出预算的情况；发现这类问题时以退出码 1 结束。关于条目未引用任何文件的提示不影响退出码 |
| `doctor` | 检查安装：Node、`.archivist/`、`config.json`、账本、规则预算和 stale 条目 |
| `health` | 一份汇总：项目中的运行情况以及需要做什么 |
| `render` | 根据账本重新生成平台视图 |
| `gc [--days N] [--apply]` | 查找 `N` 天内（默认 60 天）没有使用迹象的条目。加上 `--apply` 会弃用它们，但它们仍保留在账本中 |

### 使用历史

`.archivist/.local/usage.json` 记录每个条目的使用情况：
- 它的规则在多少个任务中为特定代码区域加载过；
- 条目在多少个任务中被使用：执行了记录的命令，或分析确认了该条目；
- 条目最近一次被使用的时间；
- 智能体对它有用或有害的反馈。

这份历史只由分析写入。`core.md` 在触及预算上限时依据它挑选条目；Codex 和 OpenCode 注入会话的 core 不考虑它。`gc` 也依据它挑选要弃用的条目：
- 对 `gc` 而言，如果在期限内条目的命令成功执行过、分析确认过它、智能体对它给出过反馈，或者它被创建或修改过，这个条目就算在用。只有当 Bash 命令行的最后一段以所记录命令的前两到三个词开头时，命令才算执行过；只有一个词的命令（例如 `make`）不计入。规则被加载不算使用。
- `gc` 不处理决策。

使用历史几乎全部由 Claude Code 收集。在 Codex、OpenCode 和 Antigravity 中：
- 分析不会应用确认，也几乎收不到反馈；
- 因琐碎而跳过、因预算而推迟或在分析关闭时采集的任务不写入任何内容；
- 只有在已开始分析的任务中执行过的命令才算作使用，即使分析以错误结束。

因此，在没有使用 Claude Code 的项目中，`gc` 会提议弃用几乎所有超过期限未改动的陷阱和流程，以及没有在已分析任务中执行过的命令。在这样的项目中，`health` 建议运行的 `gc --days 7` 涉及的也是这些条目。执行 `--apply` 之前请先查看列表：每个项目副本都有自己的使用历史，而 `gc --apply` 会写入共享的账本。

## 同一项目中的多个智能体

- 所有平台都使用同一个知识库 `.archivist/`：账本、设置、`INDEX.md` 和 ADR 都是共享的。每个平台根据账本生成自己的规则和 skills。因此，在 Codex 中记录的知识，Claude Code 在下一个会话中也能看到。
- 写入知识库受 `.archivist/.local/lock/` 锁保护，因此不同智能体的并行会话不会损坏账本。
- 每个平台按自己的策略分析自己的任务：Claude Code 自行应用高置信度条目，其他平台则把所有内容送交审核。队列是共享的，可以在任何平台上处理。
- Codex 和 Antigravity 把流程写入共享目录 `.agents/skills/`。在其中一个平台上执行 `uninstall` 也会删除另一个平台的流程，后者会在自己的下一个会话开始时恢复它们。
- 只有 Claude Code 会同步外部记忆。其他平台通过 `.archivist/` 获得共享知识。

## 团队协作

- **提交什么**：要与团队共享知识，请提交 `.archivist/` 以及你所用平台生成的规则和 skills。提交前请检查内容。如果知识应只保留在本地，请把这些目录加入 `.gitignore`。
- **各自独有的内容**：提示词、id、token 消耗、摘要、审核队列和使用历史位于已从 git 中排除的 `.archivist/.local/`。团队共享的只有进入账本的内容。
- **审核知识**：账本是文本格式的 JSONL，每行一个操作。因此，知识的变化在普通的 diff 中一目了然，可以和代码一起审核。
- **合并冲突**：
  - 在 `ledger.jsonl` 中保留双方的行，然后执行 `archivist render` 和 `archivist lint`。
  - 生成文件中的冲突同样由 `render` 解决：视图会根据账本重新生成。
- **设置**：`config.json` 由团队共享。Claude Code 的个人设置（外部记忆的选择及其密钥）保存在 `/config` 中，不会进入 git。
- **`gc --apply`**：该命令依据本地的使用历史做判断，却写入共享的账本，见[使用历史](#使用历史)。

---

[← 全部文档](README.md)

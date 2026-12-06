# 通用 CLI

[English](../en/cli.md) · [Русский](../ru/cli.md) · **简体中文**

Archivist 的所有平台共用一个 CLI。它操作项目的知识库和所选平台的视图。会话命令（Claude Code 和 OpenCode 中的 `/archivist`）和技能在各平台页面中介绍。

## 如何运行

- **Claude Code**：只要插件处于启用状态，智能体就可以在会话的 Bash 工具中以 `archivist` 调用 CLI。让智能体执行命令即可，例如 `archivist doctor`。
- **Codex、OpenCode 和 Antigravity**：命令以 `node <plugin-root>/bin/archivist <command>` 的形式运行。
  - `<plugin-root>` 是平台包的目录：对 Codex 而言是它安装的 `plugin-codex/`，对 OpenCode 和 Antigravity 而言则是仓库克隆中的 `plugin-opencode/` 和 `plugin-antigravity/`。
  - 包内的 CLI 会自动选择所属平台的 profile。
  - 最简单的做法是让智能体执行这些命令：Archivist 的技能知道包在哪里。
- **仓库克隆**：在克隆中也可以使用通用 CLI `plugin/bin/archivist`。它默认写入 Claude Code 的视图，用 `--target` 可以选择其他平台。

通用选项：

| 选项 | 含义 |
|---|---|
| `--root <dir>` | 项目目录：取从指定目录向上查找到的第一个包含 `.git` 或 `.archivist` 的目录。不带此选项时，从当前目录开始查找。只支持用空格分隔的写法：无法识别 `--root=<dir>` |
| `--target <platform>` | `claude`、`codex`、`opencode` 或 `antigravity`：写入哪个平台的视图。默认是包所属的平台，`plugin/bin/archivist` 的默认值则是 `claude` |

`archivist help` 输出命令列表。`--help`、`-h` 和不带命令运行也会这样做。遇到未知命令时，CLI 会回复 `unknown command`，并输出同样的列表。

退出码：

| 退出码 | 情形 |
|---|---|
| `0` | 命令执行成功 |
| `1` | `lint` 发现问题、`doctor` 有检查未通过、`add` 没有写入任何内容、`edit` 或 `deprecate` 找不到有效条目、`deprecate` 缺少 `--reason`，或者 `--target` 的值无效 |
| `2` | 参数错误、未知命令，或者 `apply` 或 `skip` 没有找到匹配的提议 |

## 适用于所有平台的命令

| 命令 | 作用 |
|---|---|
| `archivist init` | 如果不存在，则创建包含 `config.json` 和 `.gitignore` 的 `.archivist/`；记录 `package.json`、`Makefile`、`justfile`、`Cargo.toml` 和 `go.mod` 中的构建、测试和 lint 命令；生成平台视图 |
| `archivist status` | 命令、陷阱和决策各有多少，弃用了多少条目，有多少提议等待审核，以及最新的报告是哪一份 |
| `archivist report [file]` | `.archivist/.local/reports/` 中的最新报告，或指定的报告 |
| `archivist review [--json]` | 提议队列；`--json` 提供稳定的 id，便于智能体处理 |
| `archivist apply <n\|id\|1,3\|all>` | 按原样记录提议 |
| `archivist skip <n\|id\|1,3\|all>` | 拒绝提议；相近的新增不会再被提出 |
| `archivist add --type <command\|gotcha\|decision\|procedure> --title "…" --content "…" [--why "…"] [--paths a,b] [--evidence f1,f2]` | 手动记录知识；决策需要 `--why` |
| `archivist edit <id> [--title "…"] [--content "…"] [--why "…"] [--paths a,b]` | 修改条目；传入空的 `--paths ""` 会解除路径绑定 |
| `archivist deprecate <id> --reason "…"` | 弃用条目；它连同原因保留在账本中 |
| `archivist recall <words>` | 搜索账本（BM25）；智能体用它代替探索 |
| `archivist memory [status\|pending\|done\|skip\|allow\|deny\|none\|clear]` | 记录条目转存到智能体的记忆的进度：什么在等待、什么已完成，以及人的同意，见[外部记忆](memory.md#命令) |
| `archivist stats` | 任务指标和条目的使用情况：最多显示 15 个有使用历史的条目 |
| `archivist health` | 一份汇总：知识库、分析、故障、消耗、未使用的条目、`lint` 的发现，以及需要做什么 |
| `archivist lint` | 重复和矛盾、stale 条目、缺少原因的决策、被判定为误导多于帮助的条目、超出预算 |
| `archivist gc [--days N] [--apply] [--force]` | 默认 60 天。历史不足时，应用改动需要 `--force` |
| `archivist render` | 根据账本重新生成平台视图 |
| `archivist doctor` | 检查 Node、`.archivist/`、`config.json`、账本、规则预算和 stale 条目；在 Claude Code profile 下还检查其版本 |
| `archivist panel` | 只读的本地 Web 面板，见 [Web 面板](#web-面板) |
| `archivist uninstall [--purge]` | 移除平台视图，见[从项目中移除](#从项目中移除) |

参数规则：
- `apply` 和 `skip` 接受 `review` 中的编号、提议 id，以及用逗号或空格分隔的列表：`apply 1 3` 等同于 `apply 1,3`。`all` 只能作为唯一的参数使用。每次执行 `apply` 或 `skip` 后，剩余提议会重新编号。
- `apply` 记录提议时不考虑 `apply.*` 阈值。
- `--paths` 接受以逗号分隔的 glob 模式。带有路径的条目不会进入 `core.md`，而是进入这些路径的规则。
- `--evidence` 是条目所依据的项目文件。如果这些文件消失，条目就会变成 stale。
- 正文和原因超过 `budgets.maxContentChars` 时会被截断并加上“…”。上限为 400 个字符，流程的正文为 1500 个字符。分析更新流程时会把正文截断到通用上限。标题超过 120 个字符会被截断。
- `init` 对找到的命令使用与分析相同的 `apply.*` 阈值。如果把 `apply.autoConfidence` 提高到 0.85 以上，或者从 `apply.autoTypes` 中去掉 `command`，`init` 将什么也不记录，并提示没有找到新命令。
- `archivist recall` 和 `/archivist recall` 都只搜索账本。
- 如果有条目等待转存到智能体的记忆，并且同意为“是”或“未询问”，`add`、`apply`、`edit` 和 `deprecate` 会在输出末尾加一行 `Archivist memory: …`。智能体根据这一行启动 `memory` 技能。

`health` 和 `gc` 依赖使用历史，而使用历史几乎只在 Claude Code 中积累。在其他平台上，只有在已分析任务中执行过的命令才算作使用，因此 `gc` 会提议弃用几乎所有超过期限的陷阱和流程。执行 `--apply` 之前请先查看列表。详见[使用历史](how-it-works.md#使用历史)。

## 特定平台的命令

| 命令 | Claude Code | Codex | OpenCode | Antigravity |
|---|---|---|---|---|
| `baseline [--before <date>]` | 有 | — | — | — |
| `analysis [status\|enable\|disable]` | — | 有 | 有 | 有 |
| `analysis run` | — | 有 | — | 有 |
| `collection` | — | 有 | 等同于 `analysis` | 有 |
| `register` | — | — | — | 有 |
| 这些命令的 `--root` | 支持 | 不支持 | 不支持 | 支持 |

- 只有平台包的 CLI（`node <plugin-root>/bin/archivist`）提供这些命令，`plugin/bin/archivist --target …` 没有。
- `baseline` 从 Claude Code 的对话记录中收集引入 Archivist 之前项目各会话的指标。在其他平台上，该命令会提示不可用。
- 不带 `--root` 时，命令作用于当前目录中的项目，因此请在项目目录中运行。在 Codex 中，`analysis --root` 会报错退出，而放在动作之后（`analysis enable --root`）或用于 `collection` 时，这个选项会被悄悄忽略。在 OpenCode 中，`analysis --root` 同样会报错退出，而放在 `status`、`enable` 或 `disable` 之后时，这个选项会被忽略。
- 在 Codex 中，只要队列里还有已排期的任务（包括推迟 15 分钟的重试），`analysis run` 就会持续处理，因此可能运行很长时间。在 Antigravity 中，`analysis run` 对队列执行一次处理。
- `register` 把项目加入 Antigravity 面板的列表。Antigravity CLI 中的 `init`、`add`、`status` 和 `panel` 也会登记项目。
- `/archivist log` 是 Claude Code mod 的命令，CLI 中没有。Claude Code 中的 `/archivist memory` 显示的内容与 `archivist memory status` 相同。

## Web 面板

`archivist panel [--root <project>]` 会启动一个本地页面：
- 服务器只在随机端口上监听 `127.0.0.1`。地址中包含随机的访问令牌，不要把它保存到提交中。
- 进程需要保持运行。按 Ctrl+C 结束进程。
- 面板显示条目、搜索、审核队列和分析状态。它不会修改知识库。
- 界面目前只有俄语版。

分析区块的内容取决于 profile：
- 在 Codex、OpenCode 和 Antigravity 中，面板显示本平台的队列；
- 在 Claude Code profile 下，面板会错误地显示 Codex 的分析状态，通常是“Фоновый анализ выключен”（后台分析已关闭）。

在 Codex 中，`panel` 技能打开的就是这个面板。OpenCode Desktop 和 Antigravity 有各自的面板，见各平台页面。

## 从项目中移除

`archivist uninstall` 会移除所选平台生成的视图：

| 平台 | 规则 | 流程 |
|---|---|---|
| Claude Code | `.claude/rules/archivist/*.md` | `.claude/skills/archivist-*/` |
| Codex | `.archivist/codex/rules/*.md` | `.agents/skills/archivist-*/` |
| OpenCode | `.archivist/opencode/rules/*.md` | `.opencode/skills/archivist-*/` |
| Antigravity | `.archivist/antigravity/rules/*.md` | `.agents/skills/archivist-*/` |

删除和保留的内容：
- 只删除带有 Archivist 生成标记的文件，手写的内容会保留。目录只有在变空后才会被删除。
- 不带 `--purge` 时，账本、设置、`INDEX.md`、ADR、`.archivist/.local/`、其他平台的视图、Antigravity 面板的项目列表和外部记忆中的条目都会保留。命令会提示还剩下什么、智能体的记忆中还有多少条目，以及如何移除插件。
- Codex 和 Antigravity 共用 `.agents/skills/` 目录。在其中一个平台上执行 `uninstall` 也会删除另一个平台的流程，后者会在自己的下一个会话开始时恢复它们。
- `--purge` 还会删除整个 `.archivist/` 目录：
  - 账本、设置、`INDEX.md` 和 ADR；
  - 所有平台的本地数据；
  - Codex、OpenCode 和 Antigravity 的规则，因为它们位于 `.archivist/` 内。
- 执行 `--purge` 后，`.archivist/` 之外其他平台的视图仍会保留：`.claude/rules/archivist/`、`.claude/skills/archivist-*/`、`.opencode/skills/archivist-*/` 和 `.agents/skills/archivist-*/`。
- 仍处于启用状态的插件会在下一个会话中重新创建 `.archivist/`。Codex 在每次 `SessionStart` 时都会这样做。

要从项目中彻底移除 Archivist：

1. 如果条目曾发送到外部记忆，请在你曾表示同意的每个平台上，用 `clear` 参数调用 `memory` 技能。`uninstall` 不会动外部记忆，而 `--purge` 之后已发送条目的记账会被删除，只能手动移除那些项。
2. 在每个已接入的平台上执行 `uninstall`，并停用该平台的插件。
3. 删除 `.archivist/`：在停用最后一个插件之前执行 `uninstall --purge`，或者手动删除。

---

[← 全部文档](README.md)

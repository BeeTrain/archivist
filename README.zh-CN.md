# Archivist：AI 智能体的项目记忆

> 智能体每次都要重新摸索如何构建项目，在同样的地方反复踩坑，还会忘记代码为什么要这样组织。Archivist 替它记住这些：简明扼要，附带代码中的证据，而且只记真正能节省时间的内容。

[English](README.en.md) · [Русский](README.md) · **简体中文**

[![版本](https://img.shields.io/github/v/tag/BeeTrain/archivist?sort=semver&label=%E7%89%88%E6%9C%AC)](https://github.com/BeeTrain/archivist/releases)
[![CI](https://github.com/BeeTrain/archivist/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BeeTrain/archivist/actions/workflows/ci.yml)
[![平台](https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20OpenCode%20%C2%B7%20Antigravity-blue)](#平台)
[![许可证](https://img.shields.io/github/license/BeeTrain/archivist?label=%E8%AE%B8%E5%8F%AF%E8%AF%81)](LICENSE)
[![遥测：无](https://img.shields.io/badge/%E9%81%A5%E6%B5%8B-%E6%97%A0-brightgreen)](docs/zh-CN/privacy.md)

---

## 简介

Archivist 是一个适用于 **Claude Code**、**Codex**、**OpenCode** 和 **Google Antigravity** 的插件。它观察智能体如何完成任务，并保存下次用得上的内容：

- **命令**：项目实际上如何构建、检查和发布；
- **陷阱**：哪些地方会以不明显的方式出问题，以及怎样做才正确；
- **决策**：选了什么、为什么这样选，采用 ADR 格式；
- **流程**：重复出现的多步骤操作。经过重复和审核后，它们会变成 skills。

在之后的会话中，智能体会自行获得这些条目，在探索上花费更少的时间、token 和上下文。

Archivist 不写代码库概览，也不复述文档：只记录智能体无法从文件中快速获知的内容。同一个知识库 `.archivist/` 供全部四个平台使用。没有遥测。

如何把它装进你的智能体，见[安装](#安装)一节。不需要单独的 API 密钥：分析通过智能体自身的授权进行，消耗的是它的额度。

## 为什么需要它

| 研究表明 | Archivist 的做法 |
|---|---|
| 由 LLM 生成的上下文文件会使智能体的成功率降低 0.5–2%，成本提高 20–23%。危害主要来自重复已有的文档（[arXiv 2602.11988](https://arxiv.org/html/2602.11988v1)） | 丢弃项目 README、`AGENTS.md` 和 `CLAUDE.md` 中已经写过的内容。大多数任务一个条目也不会产生 |
| 代码库概览并不能加快查找所需文件的速度，而智能体会执行文件中写的所有内容（出处同上） | 不写概览，并把始终加载的 `core.md` 控制在严格的预算内：60 行、6000 个字符 |
| 好的指令文件能在质量不变的情况下，让中位耗时减少 28.6%，输出 token 减少 16.6%：智能体不必去猜构建和测试命令（[arXiv 2601.20404](https://arxiv.org/html/2601.20404v2)） | 保存确实奏效的准确命令，以及智能体已经踩过的陷阱 |
| 用 LLM 整体重写记忆会导致“context collapse”：实验中，记忆从 18,282 个 token 缩减到 122 个，准确率跌到初始水平以下（[ACE, arXiv 2510.04618](https://arxiv.org/html/2510.04618)） | 通过 `add` / `update` / `reinforce` / `deprecate` 这些定点操作修改条目，并用确定性代码合并，不经过 LLM |

完整研究见 [PLAN.md](PLAN.md#13-эмпирика-что-реально-экономит-ресурсы)（俄语）。

## 工作原理

```
 ┌───────────────────┐
 │  agent task       │  提示词、工具目标、命令错误、token；
 └─────────┬─────────┘  采集过程不调用模型
           │ 空闲 90 秒
 ┌─────────▼─────────┐
 │  analysis         │  损耗信号 → reflect → curate → validate；
 └─────────┬─────────┘  大多数任务不会产生任何内容
           │
 ┌─────────▼─────────┐
 │  apply / review   │  高置信度的内容立即应用（仅限 Claude Code），
 └─────────┬─────────┘  其余的等你决定
           │
 ┌─────────▼─────────┐
 │  ledger           │  .archivist/ledger.jsonl：事实来源
 └─────────┬─────────┘
           │ 渲染
 ┌─────────▼─────────┐
 │  rules and skills │  core.md、特定代码区域的规则、ADR、skills
 └─────────┬─────────┘
           ▼
   下一个会话：智能体自行加载规则
```

1. **采集**：任务进行期间，插件会记录智能体做了什么，包括提示词、工具目标、命令错误和 token 消耗。此过程不调用模型。
2. **分析**：会话空闲下来后，Archivist 会统计损耗信号，包括首次编辑前的读取、重复读取、先失败后修正的命令和用户的纠正。然后它询问模型，这个任务中有哪些值得记住。琐碎的任务会被跳过。
3. **校验**：确定性代码丢弃重复内容和项目文档中已经写过的内容，检查对文件的引用，并决定哪些立即应用、哪些送交审核。
4. **渲染**：根据账本生成规则，由智能体自行加载。`core.md` 在每个会话开始时加载。在 Claude Code 和 OpenCode 中，特定代码区域的规则在智能体处理相应文件时加载；在 Codex 和 Antigravity 中，智能体通过 `recall` 找到它们。

```
.archivist/ledger.jsonl       操作账本，事实来源
.archivist/INDEX.md           每个条目一行
.archivist/decisions/         ADR 格式的决策
.archivist/config.json        项目设置
.archivist/.local/            报告、指标和队列：只保存在本机，不进入 git
.claude/rules/archivist/      Claude Code 的规则：core.md 和特定代码区域的规则
.archivist/<platform>/rules/  Codex、OpenCode 和 Antigravity 的规则
.claude/skills/, .agents/skills/, .opencode/skills/   以 skills 形式保存的流程
```

> 在 Codex、OpenCode 和 Antigravity 中，分析是基于清理后的摘要进行的一次模型调用，所有结果都会进入审核。详见 [Archivist 的工作原理](docs/zh-CN/how-it-works.md)。

## 平台

| | Claude Code | Codex | OpenCode | Antigravity |
|---|---|---|---|---|
| 环境要求 | Claude Code ≥ 2.1.290：终端、桌面版或 VS Code | 支持插件和 command hooks 的 Codex；分析需要 Codex CLI | OpenCode 2.2.5（V2） | 支持插件、hooks 和 MCP Apps 的 Antigravity；分析需要 `agy` CLI |
| 包 | `plugin/` | `plugin-codex/` | `plugin-opencode/` | `plugin-antigravity/` |
| 知识如何送达智能体 | 每个会话都加载 `core.md`；特定代码区域的规则在处理相应文件时加载 | 会话启动时注入 core；其余内容通过 `recall` 技能获取 | 每次请求模型前，注入 core 和针对所涉文件挑选的规则 | 会话启动时注入 `core.md`；其余内容通过 `archivist-recall` 技能获取 |
| 后台分析 | 已启用 | 已关闭，可按项目启用 | 已启用 | 已关闭，可按项目启用 |
| 消耗谁的额度 | Claude Code 会话 | Codex CLI | OpenCode 中的模型提供商 | `agy` CLI |
| 审核 | 高置信度的内容直接应用 | 全部进入审核 | 全部进入审核 | 全部进入审核 |
| 界面 | 状态栏、toast、`/archivist` 报告 | 聊天旁的面板 | 📚 指示器和 Desktop 中的面板 | MCP App 面板 |

所有平台都需要 Node.js ≥ 20。只有 Claude Code 支持外部记忆（OpenViking、mem0）。

## 安装

### Claude Code

在 Claude Code 会话中执行：

```
/plugin marketplace add BeeTrain/archivist
/plugin install archivist@archivist
```

然后执行 `/reload-plugins` 或开始新会话。可以在会话的 Bash 工具中运行 `archivist init` 来准备项目，但这不是必需的。完整指南见 [Claude Code](docs/zh-CN/claude-code.md)。

### Codex

```bash
codex plugin marketplace add BeeTrain/archivist
codex plugin marketplace upgrade archivist
codex plugin add archivist-codex@archivist
```

在 Codex 设置中启用插件并允许它的 hooks，然后在项目中调用 `setup` 技能。后台分析需要单独启用，见 [Codex](docs/zh-CN/codex.md)。

### OpenCode

OpenCode 从仓库的本地克隆加载插件包：

```bash
git clone https://github.com/BeeTrain/archivist.git
```

把包的路径添加到项目的 `opencode.jsonc` 中：

```json
{
  "plugins": ["/absolute/path/to/archivist/plugin-opencode"]
}
```

然后调用 `/archivist init`。OpenCode Desktop 的指示器和面板需要单独接入，见 [OpenCode](docs/zh-CN/opencode.md)。

### Antigravity

Antigravity 同样从本地克隆加载插件包，方式是创建符号链接：

```bash
ln -s /absolute/path/to/archivist/plugin-antigravity ~/.gemini/config/plugins/archivist
```

然后在项目中调用 `archivist-setup` 技能。后台分析可以在面板中启用，也可以用命令启用，见 [Antigravity](docs/zh-CN/antigravity.md)。

### 卸载

`archivist uninstall` 会移除所选平台生成的规则和 skills，之后只需停用插件。详情见各平台页面和[从项目中移除](docs/zh-CN/cli.md#从项目中移除)一节。

## 快速开始

1. **安装插件并准备项目**：在 Claude Code 中让智能体执行 `archivist init`，在 OpenCode 中调用 `/archivist init`，在 Codex 中调用 `setup` 技能，在 Antigravity 中调用 `archivist-setup`。Archivist 会记录 `package.json`、`Makefile`、`justfile`、`Cargo.toml` 和 `go.mod` 中的构建、测试和 lint 命令。
2. **照常工作**：完成一个非琐碎的任务后，Archivist 会自行提出条目。在 Codex 和 Antigravity 中，请先启用后台分析。
3. **查看报告**：Claude Code 中用 `/archivist`，OpenCode 中用 `/archivist report` 或面板，Antigravity 中用面板，Codex 中用 `archivist report`。
4. **处理队列**：使用 `triage` 技能。智能体会自行对照代码检查技术性提议，只就决策和删除询问你。
5. **决定是否共享知识**：`.archivist/` 和生成的规则既可以提交，也可以通过 `.gitignore` 只保留在本地。
6. **重要的内容立即记录**：使用 `remember` 和 `decide` 技能，不必等待分析。

下面是智能体在每个会话开始时读取的 `core.md` 的样子。固定的标题是英文的，条目则用你的提示词所用的语言书写：

```markdown
<!-- Generated by Archivist from .archivist/ledger.jsonl. Do not edit: changes are overwritten. -->
# Project knowledge (Archivist)

Facts learned in earlier sessions. Prefer them over re-discovering; if one is wrong, say so. Before exploring, try `archivist recall <words>`.

## Commands
- **mod 的类型检查**: `npx tsc --noEmit -p tsconfig.mod.json`；根目录的 tsconfig 不检查 mod 代码。

## Gotchas
- **构建产物存放在 git 中**: 如果 `plugin*/` 中的 bundle 过时，CI 会失败；提交前请执行 `npm run build`。

## Decisions
Each in full, with its reasons: `.archivist/decisions/ADR-NNNN-*.md`.
- ADR-0003 **账本只追加写入**: 视图每次都根据账本重新生成，因此合并冲突很容易处理。
```

## 文档

| 页面 | 内容 |
|---|---|
| [Archivist 的工作原理](docs/zh-CN/how-it-works.md) | 记录哪些内容、条目的生命周期、项目中的文件、审核 |
| [Claude Code](docs/zh-CN/claude-code.md) · [Codex](docs/zh-CN/codex.md) · [OpenCode](docs/zh-CN/opencode.md) · [Antigravity](docs/zh-CN/antigravity.md) | 各平台的安装、命令、界面和设置 |
| [通用 CLI](docs/zh-CN/cli.md) | `archivist` 命令及其适用范围 |
| [设置](docs/zh-CN/configuration.md) | `.archivist/config.json`、预算和限额 |
| [外部记忆](docs/zh-CN/memory.md) | Claude Code 中的 OpenViking 和 mem0 |
| [隐私与成本](docs/zh-CN/privacy.md) | 本机存储什么、发送给模型什么、花费多少 |
| [开发](docs/zh-CN/development.md) | 构建、测试、仓库结构 |

## 常见问题

<details>
<summary><b>需要 API 密钥吗？要花多少钱？</b></summary>

分析不需要单独的密钥：它通过你的智能体的授权进行，即 Claude Code 会话、Codex CLI、OpenCode 中的模型提供商或 `agy` CLI。分析会消耗你账号的额度，或按提供商的价格计费。只有在你选择 mem0 作为外部记忆时，才需要为它提供单独的密钥。
- 分析会跳过琐碎的任务。
- 消耗受每日预算限制。
- 在 Codex 和 Antigravity 中，分析默认关闭。

详见[隐私与成本](docs/zh-CN/privacy.md)。
</details>

<details>
<summary><b>哪些数据会离开我的机器？</b></summary>

发送给模型的只有用于分析的材料，而且只通过你的智能体发送。没有遥测。条目只在 Claude Code 中才会发送到外部记忆：OpenViking 插件已连接时发送到 OpenViking，你选择了 mem0 时则发送到那里。只有你明确加入的项目才会发送到 mem0 云端。见[隐私与成本](docs/zh-CN/privacy.md)。
</details>

<details>
<summary><b>要不要提交 <code>.archivist/</code>？</b></summary>

如果想与团队共享知识，可以提交：账本只追加写入，因此合并冲突很容易处理。会话数据位于 `.archivist/.local/`，不会进入 git。如果知识应只保留在本地，请把 Archivist 的目录加入 `.gitignore`。见[团队协作](docs/zh-CN/how-it-works.md#团队协作)。
</details>

<details>
<summary><b>这会不会撑大上下文？</b></summary>

不会。`core.md` 限制在 60 行、6000 个字符以内，约合 2000 个 token。超出预算的条目只保留在 `INDEX.md` 中，并可通过 `recall` 获取。特定代码区域的规则不会预先加载：Claude Code 和 OpenCode 只在智能体处理相应文件时才加载它们，在 Codex 和 Antigravity 中则由智能体通过 `recall` 查找。
</details>

<details>
<summary><b>能在同一个项目中使用多个智能体吗？</b></summary>

可以。所有平台共用同一个 `.archivist/`，每个适配器各自更新本平台的视图。见[同一项目中的多个智能体](docs/zh-CN/how-it-works.md#同一项目中的多个智能体)。
</details>

<details>
<summary><b>必须处理审核队列吗？</b></summary>

不必。`triage` 技能会自行处理技术性提议。在 Claude Code 中，被再次提出的命令或陷阱会自动记录。未处理的提议会在 14 天或 20 个已分析的任务后删除。
</details>

<details>
<summary><b>它和 CLAUDE.md、AGENTS.md 以及记忆插件有什么不同？</b></summary>

CLAUDE.md 和 AGENTS.md 是手写的。Archivist 是对它们的补充：
- 自行从智能体的工作中发现事实；
- 对照代码核实这些事实；
- 让规则保持在预算之内；
- 弃用已经过时的内容。

记忆插件保存的是会话历史或从中提取的事实。Archivist 只保存项目的命令、陷阱、决策和流程，在 Claude Code 中还可以把它们同时写入 OpenViking 或 mem0。
</details>

<details>
<summary><b>如何卸载？</b></summary>

`archivist uninstall` 会移除所选平台生成的规则和 skills，手写的内容会保留。加上 `--purge` 选项时，还会删除 `.archivist/`，即账本、设置和所有平台的本地数据。之后在智能体中停用插件。完整步骤见[从项目中移除](docs/zh-CN/cli.md#从项目中移除)。
</details>

## 状态与计划

当前版本见上方徽章，变更历史见 [CHANGELOG.md](CHANGELOG.md)（俄语）。

- **Claude Code** 的支持最完整：自动应用高置信度条目、任务指标以及与 baseline 的对比、外部记忆。
- **Codex、OpenCode 和 Antigravity** 会把所有分析结果送交审核。这些平台暂不支持与 baseline 的对比和外部记忆。
- OpenCode 的 GUI API 尚属实验性质，构建已在 OpenCode 2.2.5 上验证。
- 面板界面目前只有俄语版。

计划中的工作包括从外部记忆接收修改：如果其他智能体修改了某个记忆项，会话启动时这项修改会作为提议进入审核。之后是接入新的记忆系统：Hindsight、supermemory，再往后是 basic-memory 和 MemPalace（[详情](docs/zh-CN/memory.md#计划)）。[PLAN.md](PLAN.md)（俄语）中还描述了 Gemini CLI 和 Cursor 的适配器、多个项目共享的知识层，以及用于 `recall` 的 MCP 服务器。

## 参与贡献

- 缺陷和想法请通过 [issue](https://github.com/BeeTrain/archivist/issues/new/choose) 提交。
- 如何提交修改，见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 安全漏洞请按 [SECURITY.md](SECURITY.md) 报告。

如果 Archivist 帮你节省了时间，请点个 ⭐：这样其他人更容易找到它。

## 许可证

[MIT](LICENSE) © BeeTrain.

Claude Code、Codex、OpenCode 和 Google Antigravity 的名称归各自的权利人所有。Archivist 是独立项目，与它们没有关联。

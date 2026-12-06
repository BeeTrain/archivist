# 适用于 OpenCode 的 Archivist

[English](../en/opencode.md) · [Русский](../ru/opencode.md) · **简体中文**

该插件适用于 **OpenCode 2.2.5（V2）**，与 Claude Code、Codex 和 Antigravity 版本共用同一个知识库 `.archivist/`。OpenCode 中的后台分析默认启用。

## 环境要求

- OpenCode **2.2.5（V2）**。不支持 V1。
- OpenCode 服务器的 `PATH` 中有 Node.js ≥ 20：`/archivist` 命令通过 `node` 运行包内的 CLI。后台分析在 OpenCode 服务器内部运行，不启动 CLI。
- 指示器和面板在 OpenCode Desktop 中工作。
- 分析使用 OpenCode 中配置的模型提供商。

## 安装与更新

OpenCode 从本地目录加载插件包：可以是仓库的克隆，也可以是包的副本。构建产物已经包含在包中，因此无需构建。更新时，拉取克隆的新版本（`git pull`）或更新副本即可。

### 用于单个项目

```bash
git clone https://github.com/BeeTrain/archivist.git
```

把包的路径添加到目标项目 `opencode.jsonc` 文件的 `plugins` 中，其他设置保持不变：

```json
{
  "plugins": ["/absolute/path/to/archivist/plugin-opencode"]
}
```

在 OpenCode 中打开项目，调用 `/archivist init`，然后调用 `/archivist analysis status`。插件会添加 `archivist` 工具以及 `archivist-recall`、`archivist-remember`、`archivist-decide`、`archivist-triage`、`archivist-memory` 技能。

### 用于所有项目

也可以把同一路径添加到全局的 `~/.config/opencode/opencode.jsonc` 中。这样 Desktop 界面会随包一起加载，无需再单独添加 `ui/` 项。

### Desktop 界面

Desktop 从其后台服务器的插件中加载界面部分。如果只在项目的 `opencode.jsonc` 中接入了该包，请在全局 `~/.config/opencode/opencode.jsonc` 的 `plugins` 中添加同一个包的 **`ui/` 子目录**的路径：

```json
{
  "plugins": ["/absolute/path/to/archivist/plugin-opencode/ui"]
}
```

`ui/` 这一项只接入界面。采集和分析仍然只在接入了主插件的项目中启用。不要同时在全局添加主包和 `ui/` 项。

### 包副本

可以把 `plugin-opencode/` 目录复制到项目中，例如复制到 `.opencode/plugins/archivist`，并在 `plugins` 中填写副本的路径。副本中必须包含 `package.json`、`index.js`、`bin/`、`skills/` 和 `ui/`。此时，Desktop 界面要指定副本的 `ui/` 子目录：

```json
{
  "plugins": ["/absolute/path/to/project/.opencode/plugins/archivist/ui"]
}
```

副本不会自动更新：Archivist 发布新版本后，请替换它。

## OpenCode 中的工作方式

- 每次请求模型之前，会注入 core，以及一组为任务已读取或修改过的文件挑选、总量受限的规则。
- 如果你已同意把知识保存到智能体的记忆中，并且有条目等待转存，还会一并加入一行 `Archivist memory: …`，见[外部记忆](memory.md)。
- 插件采集清理后的请求、回复文本、工具目标、简短的错误信息和指标。不采集已读取文件的内容、补丁和模型的推理过程。
- 采集仅限于当前目录的主会话。子智能体和其他项目的会话不会混入。
- 规则写入 `.archivist/opencode/rules/`，流程写入 `.opencode/skills/`。不会修改 Claude Code 和 Codex 的文件。

## 命令与技能

会话中可以使用 `/archivist <subcommand>` 命令，以及支持相同子命令的 `archivist` 工具。与 Claude Code 不同，不带参数的 `/archivist` 显示的是**状态**，报告需要通过 `report` 显式请求。

| 命令 | 作用 |
|---|---|
| `/archivist` / `/archivist status` | 条目数量和待审核的提议数量 |
| `/archivist init` | 准备项目，并记录清单文件中的命令 |
| `/archivist recall <words>` | 按主题查找知识 |
| `/archivist memory [status\|pending\|done\|skip\|allow\|deny\|none\|clear]` | 记录条目转存到智能体的记忆的进度，见[外部记忆](memory.md#命令) |
| `/archivist review [--json]` | 显示审核队列；`--json` 返回稳定的 id，便于智能体处理 |
| `/archivist apply <n\|id\|1,3\|all>` / `/archivist skip <n\|id\|1,3\|all>` | 接受或拒绝提议 |
| `/archivist add …` / `/archivist edit <id> …` / `/archivist deprecate <id> --reason …` | 记录、修改或弃用知识；参数与[通用 CLI](cli.md) 中相同 |
| `/archivist report` | 项目共享报告目录中的最新报告；面板中还单独提供 OpenCode 的最近一次分析 |
| `/archivist health` / `/archivist stats` | 来自通用 CLI 的知识库和指标汇总；诊断内容与 Claude Code 的 mod 不同 |
| `/archivist lint` / `/archivist gc` / `/archivist render` / `/archivist doctor` | 检查和维护知识库、重新生成规则、诊断安装 |
| `/archivist analysis [status\|enable\|disable]` | 查看、启用或关闭后台分析；`collection` 与之相同 |
| `/archivist help` | 命令列表 |
| `/archivist-panel` | 在 OpenCode Desktop 中打开面板；点击 📚 也可以打开 |

这些命令的工作方式：
- `/archivist …` 的结果会加入会话队列，不会触发模型运行，智能体在下次继续时才会收到它。如果智能体需要立即拿到结果，请使用 `archivist` 工具。
- `/archivist` 只在接入了插件的项目的主会话中可用。
- 通过 `/archivist` 无法使用 `panel`、`baseline`、`uninstall` 和 `log`，也无法使用 `--root` 和 `--target` 选项：
  - Web 面板 `panel` 和卸载命令 `uninstall` 需要在终端中通过 `node <plugin-root>/bin/archivist` 运行，其中 `<plugin-root>` 是 `plugin-opencode/` 的路径；
  - `log` 尚未移植；
  - OpenCode 未实现 `baseline`。

让智能体按名称调用技能：

| 技能 | 作用 |
|---|---|
| `archivist-recall` | 在探索项目之前查找知识；查完账本后，智能体会用同样的词在连接的记忆中也搜索一遍 |
| `archivist-remember` | 保存准确的命令或不明显的陷阱 |
| `archivist-decide` | 以 ADR 形式记录已商定的决策及其原因 |
| `archivist-triage` | 对照代码检查技术性提议；决策和删除需与用户确认 |
| `archivist-memory` | 把条目转存到连接在智能体上的记忆中；`retry` 处理已推迟的条目，`clear` 移除已保存的内容 |

## 界面

OpenCode Desktop 的输入框上方会出现一个指示器，显示条目数量、审核队列和分析状态，例如“📚 12 записей · 1 на ревью”（12 个条目 · 1 个待审核）。如果与服务器失去连接，它会显示“📚 Архивист · нет связи”（Archivist · 无连接）。在首次收到数据之前，指示器不会出现。

点击指示器会打开“📚 Архивист”（Archivist）面板。也可以通过 `/archivist-panel` 命令或侧边选项卡菜单中的“📚 Архивист”项打开它。面板中有：
- “Записи”（条目）、“Ревью”（审核）和“Последний отчёт”（最新报告）选项卡；
- “Поиск по знаниям”（搜索知识）搜索框；
- “Обновить”（刷新）按钮。

队列中的每个提议都有“Принять”（接受）和“Отклонить”（拒绝）按钮。决策、删除以及替换现有条目的条目标记为“На ваше усмотрение”（由你决定），其余的标记为“Предложение анализатора”（分析器的提议）。

分析结束后会出现“Архивист завершил анализ”（Archivist 已完成分析）通知，带有“Открыть”（打开）按钮。

面板的行为：
- 数据每两秒刷新一次，读取当前项目的知识库；
- 切换项目时，之前的数据会被隐藏；
- 显示过程不调用模型。

在面板中无法添加、修改或弃用条目，也无法启用分析：这些操作请使用 `/archivist` 命令。

界面目前只有俄语版。OpenCode 的 GUI API 尚属实验性质，构建已在 OpenCode Desktop 2.2.5 上验证。

## 后台分析

分析默认启用：
- 任务结束并经过空闲时长（`analyzer.idleSeconds`，90 秒）后，服务器会单独调用一次模型，不带工具，也不写入聊天历史。
- 使用会话的模型或 `opencode.model` 中指定的模型。
- 清理后的摘要经过通用分析器和校验，所有变更都送交审核。
- 新的请求会取消等待和过时的分析。
- 队列、去重状态和每日限额都保存在磁盘上。重启后，服务器加载项目时会继续处理。
- 琐碎任务和没有请求文本的任务会被跳过。
- 出错时，分析在 15 分钟后重试，总共最多尝试三次。

要关闭分析，请调用 `/archivist analysis disable` 或设置 `opencode.enabled: false`。此后不再采集新的摘要，也不会启动分析。智能体仍会得到 core，也可以用 `recall` 搜索知识，但为任务文件挑选的规则不再更新，在新会话中也不再注入。

## 设置

在 `.archivist/config.json` 中：

```json
{
  "opencode": {
    "enabled": true,
    "model": "",
    "timeoutSeconds": 120,
    "maxCallsPerDay": 20
  }
}
```

| 配置项 | 默认值 | 含义 |
|---|---|---|
| `opencode.enabled` | `true` | 采集摘要并运行后台分析；也可以通过 `analysis enable` / `disable` 修改 |
| `opencode.model` | `""` | 分析使用的模型，格式为 `provider/model`；留空表示使用当前会话的模型 |
| `opencode.timeoutSeconds` | `120` | 分析的超时时间 |
| `opencode.maxCallsPerDay` | `20` | 每天最多尝试分析的次数，包括重试 |

OpenCode 基于摘要进行分析，并把所有变更送交审核。配置项 `analyzer.reflect`、`analyzer.curateModel`、`apply.auto*` 和 `review.promoteOnRepeat` 不影响分析。在这里，`apply.auto*` 只作用于 `/archivist init` 记录的命令。空闲时长通过 `analyzer.idleSeconds` 设置，每日 token 预算通过 `analyzer.maxTokensPerDay` 设置。

2.2.5 的生成 API 只返回文本，因此 token 消耗按请求和回复的长度估算。适配器拿不到准确的 token 数和金额。预算的计算方式见[设置](configuration.md#分析预算)页面。

Claude Code 的额度窗口和报告相关参数不适用于 OpenCode。`memory.*` 配置项在所有平台上都生效，见[外部记忆](memory.md#项目设置)。

## 存储的内容与发送给模型的内容

- 清理后的请求和回复、工具目标、简短的错误信息和指标保存在 `.archivist/.local/opencode/` 中，该目录会自动从 git 中排除。
- 分析时，摘要和相关知识会通过 OpenCode 的提供商传给模型。调用会消耗提供商的额度，或按其价格计费。
- 面板通过 OpenCode 服务器读取当前项目的数据，不会访问模型。

## 限制

- OpenCode 的 GUI API 尚属实验性质，验证针对的是 2.2.5 版本。
- token 消耗是按文本长度估算的，只有调用次数受到硬性限制。
- 没有 `log` 和 `baseline` 命令，也没有与 baseline 的对比。

## 卸载

在项目目录中执行：

```bash
node /absolute/path/to/plugin-opencode/bin/archivist uninstall
```

然后从 OpenCode 设置中移除主包，以及 `ui/` 项（如果有）。如果是以副本方式安装的，还要删除副本目录。

`uninstall` 会删除 `.archivist/opencode/rules/` 中的规则和 `.opencode/skills/archivist-*/` 中的流程。`--purge` 还会删除所有平台共享的知识库 `.archivist/`。完整的移除步骤见[从项目中移除](cli.md#从项目中移除)。

---

[← 全部文档](README.md)

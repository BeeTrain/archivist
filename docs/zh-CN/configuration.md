# 设置

[English](../en/configuration.md) · [Русский](../ru/configuration.md) · **简体中文**

项目设置保存在 `.archivist/config.json` 中，所有平台通用。本页介绍通用配置项以及分析预算的计算方式。各平台专用的配置项见其各自的页面。

## 文件位置

- `archivist init` 会创建带有默认值的 `.archivist/config.json`。如果文件不存在，同样使用这些默认值。
- 文件中只需保留修改过的配置项。它会叠加在默认值之上：嵌套对象会合并，列表则整体替换。
- 如果 JSON 无法解析，Archivist 会静默地使用默认值运行。`archivist doctor` 会报告这类错误。
- 这个文件可以提交：设置由团队共享。Claude Code 的个人设置（外部记忆的选择及其密钥）在 `/config` 中配置，不会进入 git，见[外部记忆](memory.md)。

## 通用配置项

以下配置项四个平台都会读取。

| 配置项 | 默认值 | 含义 |
|---|---|---|
| `enabled` | `true` | 项目总开关：设为 `false` 时，不分析任务，Codex、OpenCode 和 Antigravity 不采集材料，也不注入知识。Claude Code 仍会记录过程日志，并在下一次会话开始时不经分析将其删除；已生成的规则仍然保留并继续加载。CLI 不检查此配置项 |
| `language` | `"auto"` | 条目使用的语言：`auto` 表示跟随用户提示词的语言，也可以指定语言，例如 `"Russian"`。只有在这里指定俄语时，`init` 才会用俄语为找到的命令写标题 |
| `analyzer.idleSeconds` | `90` | 一轮结束后空闲多少秒即视为任务结束 |
| `analyzer.minToolCalls` | `5` | 琐碎任务的阈值：如果任务中没有编辑、失败的命令和用户纠正，且工具调用次数低于此值，就跳过该任务 |
| `analyzer.maxTokensPerDay` | `3000000` | 每日分析预算，以加权 token 计，见[分析预算](#分析预算) |
| `budgets.coreLines` / `budgets.coreChars` | `60` / `6000` | `core.md` 的上限：超出上限时，使用历史最差的条目转入 `INDEX.md`，仍可通过 recall 获取 |
| `budgets.pathFileLines` / `budgets.pathFileChars` | `40` / `3000` | 每个特定代码区域规则文件的上限。OpenCode 也用同一个 `pathFileChars` 限制它注入请求的所有特定代码区域规则 |
| `budgets.maxContentChars` | `400` | 条目正文和原因的长度：超出部分截断并加上“…”。流程正文最多 1500 个字符，任何条目的标题最多 120 个字符 |
| `rules.files` | `true` | 是否生成规则文件和 skills，见[规则文件](#规则文件) |
| `rules.decisions` | `"compact"` | 决策如何写入 `core.md`，见[规则文件](#规则文件) |
| `privacy.excludePaths` | `.env*`, `**/.env*`, `**/secrets/**`, `**/*.pem`, `**/*.key`, `**/id_rsa*` | 既不进入账本、也不作为条目证据的文件；哪些内容会发送给模型取决于平台，见[敏感信息与排除的文件](privacy.md#敏感信息与排除的文件) |
| `review.expireDays` / `review.expireTasks` | `14` / `20` | 未处理的提议在经过这么多天或这么多个已分析任务后删除，以先到者为准。期限在分析启动时检查 |

### 规则文件

`rules.files: false` 会关闭 `core.md`、特定代码区域规则文件和流程 skills 的生成。已生成的文件会在下次渲染时删除，`INDEX.md` 和 ADR 则保留。这对智能体的影响：
- 在 Claude Code 中，知识只能通过 recall 和外部记忆送达智能体。
- Codex、OpenCode 和 Antigravity 仍然会把 core 注入会话，OpenCode 还会注入为任务文件挑选的规则：注入不受此配置项影响。
- 所有平台上以 skills 形式存在的流程都会消失。

`rules.decisions` 决定决策在 `core.md` 中的呈现方式：
- `compact`：标题和第一句话，不超过 120 个字符；
- `full`：完整正文，写成一行。这时较长的决策会把其他条目挤出 `core.md`。

在特定代码区域的规则文件中，决策总是完整写出。决策的原因只写在它的 ADR 中，`core.md` 中的“Decisions”部分会引用 ADR 文件。

## 分析预算

分析会消耗你的智能体的 token，因此它有每日预算 `analyzer.maxTokensPerDay`：3,000,000 个加权 token。
- 输入 token、输出 token 和缓存写入按全额计算，缓存读取按 0.1 的系数计算。
- 按 UTC 计算自然日。

### Claude Code

- 预算由本机上的所有项目共享。消耗记录保存在插件存储中。
- 没有预留量。当天已消耗量达到预算后，不再启动分析。每次分析结束后，把实际消耗计入总量。
- 当订阅额度窗口的占用达到或超过 `analyzer.maxRateLimitPercent`（默认 90%）时，分析也会推迟。
  - `analyzer.useCredits: true` 会取消 `five_hour` 和 `seven_day` 窗口的这一限制。
  - 网关的消费限额（`spend_limit`）始终有效。

### Codex、OpenCode 和 Antigravity

- 预算按项目分别计算。每天的调用次数和 token 数保存在 `.archivist/.local/<platform>/budget-<date>.json` 中。
- 每次调用模型之前，预留 50,000 个加权 token 和一次调用。收到响应后，用实际消耗替换预留量。
- 如果调用失败或没有返回消耗数据，预留量会一直计入，直到当天结束。
- 调用计数只增不减：`<platform>.maxCallsPerDay` 限制的是尝试次数，包括失败的尝试和重试。失败的任务在 15 分钟后重试，总共最多尝试三次。
- 预算或调用次数上限用完时，任务推迟 15 分钟。
  - 如果剩余预算容纳不下预留量，OpenCode 不会发起调用。
  - 只要预算没有完全用尽，Codex 和 Antigravity 就会发起调用。

消耗数据的来源：
- **Codex**：来自 Codex CLI 的响应。已缓存的输入按缓存读取计算。
- **OpenCode**：根据请求和回复的长度估算，因为 2.2.5 的生成 API 只返回文本。
- **Antigravity**：来自 `agy` 响应中的 `usage` 或 `stats` 块。如果没有这个块，就按预留量计入。

## 平台配置项

| 平台 | 配置项 | 详见 |
|---|---|---|
| Claude Code | `analyzer.reflect`, `analyzer.forkMaxContextTokens`, `analyzer.curateModel`, `analyzer.maxRateLimitPercent`, `analyzer.useCredits`, `apply.*`, `review.promoteOnRepeat`, `report.*` | [Claude Code：设置](claude-code.md#设置) |
| Claude Code，外部记忆 | `memory.enabled`、`memory.project` 以及 `/config` 中的个人字段 | [外部记忆](memory.md#命令与项目设置) |
| Codex | `codex.*` | [Codex：设置](codex.md#设置) |
| OpenCode | `opencode.*` | [OpenCode：设置](opencode.md#设置) |
| Antigravity | `antigravity.*` | [Antigravity：设置](antigravity.md#设置) |

`apply.autoConfidence` 和 `apply.autoTypes` 在所有平台上也作用于 `init`：它以 0.85 的置信度记录找到的命令，并且同样要通过这两项阈值。如果把阈值提高到 0.85 以上，或者从 `apply.autoTypes` 中去掉 `command`，`init` 将什么也不记录。

## config.json 示例

`archivist init` 创建的文件如下：

```json
{
  "enabled": true,
  "codex": {
    "enabled": false,
    "model": "",
    "timeoutSeconds": 120,
    "maxCallsPerDay": 20
  },
  "opencode": {
    "enabled": true,
    "model": "",
    "timeoutSeconds": 120,
    "maxCallsPerDay": 20
  },
  "antigravity": {
    "enabled": false,
    "model": "",
    "cliPath": "",
    "timeoutSeconds": 120,
    "maxCallsPerDay": 20
  },
  "language": "auto",
  "analyzer": {
    "idleSeconds": 90,
    "minToolCalls": 5,
    "reflect": "fork",
    "forkMaxContextTokens": 300000,
    "curateModel": "haiku",
    "maxTokensPerDay": 3000000,
    "maxRateLimitPercent": 90,
    "useCredits": false
  },
  "apply": {
    "autoConfidence": 0.8,
    "autoTypes": [
      "command",
      "gotcha",
      "decision"
    ]
  },
  "budgets": {
    "coreLines": 60,
    "coreChars": 6000,
    "pathFileLines": 40,
    "pathFileChars": 3000,
    "maxContentChars": 400
  },
  "rules": {
    "decisions": "compact",
    "files": true
  },
  "memory": {
    "enabled": true,
    "project": "auto"
  },
  "privacy": {
    "excludePaths": [
      ".env*",
      "**/.env*",
      "**/secrets/**",
      "**/*.pem",
      "**/*.key",
      "**/id_rsa*"
    ]
  },
  "report": {
    "mode": "quiet",
    "toastMs": 15000
  },
  "review": {
    "promoteOnRepeat": true,
    "expireDays": 14,
    "expireTasks": 20
  }
}
```

如果只想修改几个配置项，只写这几项即可：

```json
{
  "language": "Russian",
  "codex": { "enabled": true }
}
```

---

[← 全部文档](README.md)

# Archivist 文档

[English](../en/README.md) · [Русский](../ru/README.md) · **简体中文**

Archivist 从智能体的任务中保存知识（准确的命令、不明显的陷阱和已经做出的决策），并在之后的会话中把它们交给智能体。这里是详细文档，简要概览见 [README](../../README.zh-CN.md)。

## 入门

- [Archivist 的工作原理](how-it-works.md)：记录哪些内容、条目的生命周期、项目中会出现什么，以及如何处理提议。

## 平台

| 平台 | 页面 |
|---|---|
| Claude Code | [适用于 Claude Code 的 Archivist](claude-code.md) |
| Codex | [适用于 Codex 的 Archivist](codex.md) |
| OpenCode | [适用于 OpenCode 的 Archivist](opencode.md) |
| Google Antigravity | [适用于 Antigravity 的 Archivist](antigravity.md) |

各平台页面的结构相同，每页都有以下章节：
- 环境要求；
- 安装与更新；
- 在该平台上的工作方式；
- 命令与技能；
- 界面；
- 后台分析；
- 设置；
- 存储的内容与发送给模型的内容；
- 限制；
- 卸载。

Claude Code 页面还有“指标与诊断”和“外部记忆”两个章节。

## 参考

- [通用 CLI](cli.md)：`archivist` 命令及其适用范围。
- [设置](configuration.md)：`.archivist/config.json`、预算和限额。

## 专题

- [外部记忆](memory.md)：OpenViking 和 mem0（仅限 Claude Code），以及供记忆插件作者参考的记忆项格式。
- [隐私与成本](privacy.md)：本机存储什么、发送给模型什么，以及花费多少。

## 开发

- [开发](development.md)：从源码构建、检查、测试、仓库结构以及文档翻译规则。
- 内部笔记（俄语）：[PLAN.md](../../PLAN.md)、[docs/spikes.md](../spikes.md)、[docs/codex-plan.md](../codex-plan.md)、[docs/superpowers/](../superpowers/)。

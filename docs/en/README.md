# Archivist documentation

**English** · [Русский](../ru/README.md) · [简体中文](../zh-CN/README.md)

Archivist saves knowledge from the agent's tasks — exact commands, non-obvious gotchas and decisions made — and gives it back to the agent in later sessions. This is the detailed documentation; a short overview is in the [README](../../README.en.md).

## Getting started

- [How Archivist works](how-it-works.md) — what gets recorded, the lifecycle of an entry, what appears in the project and how to go through proposals.

## Platforms

| Platform | Page |
|---|---|
| Claude Code | [Archivist for Claude Code](claude-code.md) |
| Codex | [Archivist for Codex](codex.md) |
| OpenCode | [Archivist for OpenCode](opencode.md) |
| Google Antigravity | [Archivist for Antigravity](antigravity.md) |

All platform pages follow the same layout, with these sections:
- requirements;
- install and update;
- how it works on the platform;
- commands and skills;
- interface;
- background analysis;
- settings;
- what is stored and what goes to the model;
- limitations;
- uninstall.

The Claude Code page also has the sections "Metrics and diagnostics" and "External memory".

## Reference

- [Shared CLI](cli.md) — `archivist` commands and where they work.
- [Settings](configuration.md) — `.archivist/config.json`, budgets and limits.

## Topics

- [External memory](memory.md) — how the agent carries entries to the memory connected to it, consent and the `archivist memory` commands.
- [Privacy and cost](privacy.md) — what is stored on the machine, what goes to the model and what it costs.

## Development

- [Development](development.md) — building from source, checks, tests, repository structure and the rules for translating the documentation.
- Internal notes (in Russian): [PLAN.md](../../PLAN.md), [docs/spikes.md](../spikes.md), [docs/codex-plan.md](../codex-plan.md), [docs/superpowers/](../superpowers/).

# Privacy and cost

**English** · [Русский](../ru/privacy.md) · [简体中文](../zh-CN/privacy.md)

This page describes what Archivist stores, what it passes on and to whom, and what analysis costs on all four platforms.

## In short

- **No telemetry** on any platform. The sections below describe what is sent for analysis and external memory.
- **Knowledge is stored in the project** as ordinary files, JSONL and Markdown. You decide which of them go into git.
- **Session data** — prompts, ids, token usage, digests — lives in `.archivist/.local/` and is automatically excluded from git. In Claude Code, the activity log stays outside the project, in the plugin storage, until analysis.
- **Material for analysis** goes only to the model you already use, and only under your agent's sign-in. Archivist has no API key of its own.
- **Entries go to external memory** carried by the agent, whichever memory is connected to it, and only after your consent. Archivist does not know where this memory stores data and does not check it.
- **Secrets are masked**, but this guards against accidents and is not a guarantee.

## What is stored on your machine

The project holds the knowledge itself: the ledger, settings, `INDEX.md`, ADRs, rules and skills. These files can be committed. For each entry, the ledger stores the fact, the paths to the evidence files and the task segment id.

Everything else lives in `.archivist/.local/`, on this machine only. The very first write to `.archivist/` creates `.archivist/.gitignore` with the line `.local/`, even if `archivist init` was never run.

| Path in `.archivist/.local/` | What is there | Platforms |
|---|---|---|
| `reports/` | a report on each analyzed task: prompt quotes, session id, token usage | all |
| `proposals/` | proposals awaiting review | all |
| `metrics.jsonl`, `usage.json`, `analyses.jsonl` | task metrics, entry usage history, every analysis run with its outcome and cost | all |
| `skipped.jsonl` | rejected proposals, so that such additions are not proposed again | all |
| `procedure-candidates.jsonl` | action sequences seen once | all |
| `baseline.json` | session metrics from before Archivist | Claude Code |
| `agent-memory.json` | the consent to carry entries to the agent's memory and the books on what was sent, separately for each platform | all |
| `codex/` | hook event metadata with hashed ids; with analysis on, task digests; the queue and budget | Codex |
| `opencode/` | sanitized requests and replies, tool targets, short errors and metrics; the queue and budget | OpenCode |
| `antigravity/` | event metadata; with analysis on, task digests; the queue and budget | Antigravity |

What is collected during a task:
- **Claude Code** — the session activity log: prompts, agent answers (up to 2000 characters per turn), tool targets, command errors, loaded rules and token usage.
- **Codex.** Without analysis, only event metadata is saved. With analysis, a limited digest is added: requests, final replies, tool targets and short errors. Transcripts, patches and full tool results are not saved.
- **OpenCode** — sanitized requests and replies of the main session, tool targets, short errors and metrics. The contents of files read, patches and the model's reasoning are not collected.
- **Antigravity.** Without analysis, only event metadata is saved. With analysis, a digest is added, and at `Stop` only a short fragment of the agent's last reply is taken from the transcript.

Outside the project:
- **Claude Code** keeps in the plugin storage, in the Claude Code settings directory, the day's analysis spending, the mod log and the activity log of tasks not yet analyzed: unmasked prompts, agent answers of up to 2000 characters per turn and tool targets. A task's log is deleted after analysis or after three failed attempts.
- **Antigravity** stores up to 30 panel projects, the last project and up to 200 hashed conversation-to-project mappings in `~/.gemini/antigravity/archivist-state.json`. With `"enabled": false`, hooks update only project information.

Codex events have no rotation yet: keep an eye on the size of `.archivist/.local/codex/`.

## What goes to the model

| Platform | When | What the model gets | Through |
|---|---|---|---|
| Claude Code | after a non-trivial task, when the session has gone quiet | reflect: a short question on top of the session's own context, or a task digest; curate: the reflect notes, task signals and the most relevant ledger entries | the Claude Code session's sign-in |
| Codex | only with `codex.enabled` | the sanitized task digest and relevant entries | an isolated `codex exec` under the Codex CLI sign-in |
| OpenCode | by default, while `opencode.enabled` is on | the sanitized task digest and relevant entries | the model provider configured in OpenCode |
| Antigravity | only with `antigravity.enabled` | the sanitized task digest and relevant entries | the signed-in `agy` CLI |

- The model is not called for trivial tasks. In Codex, OpenCode and Antigravity, it is not called for tasks without request text either.
- Archivist checks proposals against project documentation locally. This step keeps the files local. See [which files are checked](how-it-works.md#lifecycle).
- The panels work locally and do not call the model.

## External memory

Archivist does not connect to memory systems. The agent carries entries to the memory connected to it, on any of the four platforms:
- Before the first save the agent asks for consent once and names the memory. Until the answer is "yes", no `archivist memory` command gives the agent the text of entries.
- The text of entries with a signature goes to memory. Reports, metrics, prompts and replies do not go there.
- The agent's memory decides where the entries go. If it is a cloud memory, after your "yes" the project's entries go to that cloud. Archivist does not know this and does not check it.
- If memory was connected later or changed, call the `memory` skill: the agent will ask for consent again.
- The `memory.enabled: false` key turns carry-over off in the project. The answer "no" turns it off in your copy of the project.

For exactly what goes and what Archivist does not guarantee, see the [External memory](memory.md#what-goes-to-memory) page.

## Secrets and excluded files

Secrets are masked in commands, digests, signals sent to the model and entry text. Claude Code keeps the original prompts in its activity log. Masking covers:
- API keys and tokens;
- passwords in assignments;
- private keys;
- passwords in URLs.

A new entry from analysis that needed masking goes to review. An entry added or edited by hand, and an update to an existing entry, are masked and written right away.

Masking guards against accidents and is not a guarantee: a short secret of an unusual shape will get through. Do not paste secrets into prompts, and check changes in `.archivist/` before committing. If a secret that the patterns are meant to catch got into the ledger, rules, the model or external memory, report it as a vulnerability; see [SECURITY.md](../../SECURITY.md#english).

`privacy.excludePaths` lists files that never get into the ledger or entry evidence. They do not reach the model in Codex, OpenCode and Antigravity, while in Claude Code they can be mentioned in the notes for analysis. By default these are `.env*`, `**/.env*`, `**/secrets/**`, `**/*.pem`, `**/*.key` and `**/id_rsa*`. How the platforms apply this list:
- Claude Code records tool events for such files without the target: only the tool name stays in the activity log. A Bash command that mentions them stays in the activity log, but with secrets masked. The notes for analysis are built from the session itself, so the path of such a file — and, when reflect runs through `fork`, a retelling of its contents — can reach the model.
- Codex, OpenCode and Antigravity drop every line of the digest that mentions an excluded path.
- Excluded files are not read during the check against the project documentation.

## Cost

Archivist has no API key of its own. Analysis calls use your account's limits or are billed at the provider's rates:
- Claude Code — under the session's own sign-in;
- Codex — under the sign-in of the installed Codex CLI;
- OpenCode — through the model provider configured in it;
- Antigravity — under the sign-in of the installed `agy` CLI.

What this looks like on each platform:
- **Claude Code.** Analysis runs after non-trivial tasks. `fork` reads the session's cached context, so you pay for the cache read and a short reply, followed by curation on haiku. The cost of each step is shown in the report. The `rewake` report mode costs one more short model turn.
- **Codex and Antigravity.** Analysis is off by default and does not call the model. Once it is enabled, a project gets up to 20 attempts per day.
- **OpenCode.** Analysis is on by default, and usage is estimated from text length. You can turn analysis off with `/archivist analysis disable` or the `opencode.enabled: false` key.

Daily limits and the token reserve are described in [Analysis budget](configuration.md#analysis-budget).

---

[← All documentation](README.md)

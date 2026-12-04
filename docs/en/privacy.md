# Privacy and cost

**English** · [Русский](../ru/privacy.md) · [简体中文](../zh-CN/privacy.md)

This page describes what Archivist stores, what it passes on and to whom, and what analysis costs on all four platforms.

## In short

- **No telemetry** on any platform: Archivist sends nothing to its authors or to third parties.
- **Knowledge is stored in the project** as ordinary files, JSONL and Markdown. You decide which of them go into git.
- **Session data** — prompts, ids, token usage, digests — lives in `.archivist/.local/` and is automatically excluded from git. In Claude Code, the activity log stays outside the project, in the plugin storage, until analysis.
- **Material for analysis** goes only to the model you already use, and only under your agent's sign-in. Archivist has no API key of its own.
- **Entries go to external memory** only in Claude Code: to OpenViking if its plugin is connected to the session (the default `auto` mode), or to mem0 if you chose it in `/config`. They go to the mem0 cloud only for explicitly enabled projects.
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
| `memory-<store>.json` | what was sent to external memory from this copy of the project | Claude Code |
| `codex/` | hook event metadata with hashed ids; with analysis on, task digests; the queue and budget | Codex |
| `opencode/` | sanitized requests and replies, tool targets, short errors and metrics; the queue and budget | OpenCode |
| `antigravity/` | event metadata; with analysis on, task digests; the queue and budget | Antigravity |

What is collected during a task:
- **Claude Code** — the session activity log: prompts, agent answers (up to 2000 characters per turn), tool targets, command errors, loaded rules and token usage.
- **Codex.** Without analysis, only event metadata is saved. With analysis, a limited digest is added: requests, final replies, tool targets and short errors. Transcripts, patches and full tool results are not saved.
- **OpenCode** — sanitized requests and replies of the main session, tool targets, short errors and metrics. The contents of files read, patches and the model's reasoning are not collected.
- **Antigravity.** Without analysis, only event metadata is saved. With analysis, a digest is added, and at `Stop` only a short fragment of the agent's last reply is taken from the transcript.

Outside the project:
- **Claude Code** keeps in the plugin storage, in the Claude Code settings directory, the day's analysis spending, the mod log and the activity log of tasks not yet analyzed: unmasked prompts, agent answers of up to 2000 characters per turn and tool targets. A task's log is deleted after analysis or after three failed attempts. The plugin's personal settings are set in `/config`, and the mem0 key is kept in the system keychain.
- **Antigravity** keeps in `~/.gemini/antigravity/archivist-state.json` the panel's project list (up to 30), the last project and the project directory for each of the last 200 conversations; conversation ids are stored unhashed. The file is updated on every hook event, even if analysis is off or `"enabled": false` is set.

Codex events have no rotation yet: keep an eye on the size of `.archivist/.local/codex/`.

## What goes to the model

| Platform | When | What the model gets | Through |
|---|---|---|---|
| Claude Code | after a non-trivial task, when the session has gone quiet | reflect: a short question on top of the session's own context, or a task digest; curate: the reflect notes, task signals, the most relevant ledger entries and what was found in external memory, if it is on | the Claude Code session's sign-in |
| Codex | only with `codex.enabled` | the sanitized task digest and relevant entries | an isolated `codex exec` under the Codex CLI sign-in |
| OpenCode | by default, while `opencode.enabled` is on | the sanitized task digest and relevant entries | the model provider configured in OpenCode |
| Antigravity | only with `antigravity.enabled` | the sanitized task digest and relevant entries | the signed-in `agy` CLI |

- The model is not called for trivial tasks. In Codex, OpenCode and Antigravity, it is not called for tasks without request text either.
- Archivist checks proposals against the project documentation (`README.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`) locally, so as not to duplicate it. These files are not passed to the model.
- The panels work locally and do not call the model.

## External memory

Only Claude Code uses external memory. External memory gets sanitized entries and search queries, but not reports or metrics:
- Entries and queries go to the mem0 cloud only for projects you enabled with `/archivist memory on` or in `/config`.
- OpenViking and your own mem0 server get all projects: that is your own storage.
- Your own mem0 server computes embeddings through OpenAI or Gemini, so the text of entries and queries reaches them too. OpenViking computes the query embedding with the provider from its own settings.
- The `off` option in `/config` or the `memory.enabled: false` key in the project turns off sync and reading.

For exactly what goes where, see the [External memory](memory.md#what-goes-to-memory) page.

## Secrets and excluded files

Secrets are masked in collected commands and digests, in the notes for the model and in the text of entries. In Claude Code, prompts in the activity log are not masked, and a fragment of a follow-up prompt (up to 200 characters) is passed to the analysis model as is. What gets masked:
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

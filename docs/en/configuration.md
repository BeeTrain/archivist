# Settings

**English** · [Русский](../ru/configuration.md) · [简体中文](../zh-CN/configuration.md)

Project settings live in `.archivist/config.json` and are shared by all platforms. This page describes the shared keys and how the analysis budget is counted. The keys of individual platforms are described on their pages.

## Where it lives

- `archivist init` creates `.archivist/config.json` with the default values. If there is no file, the same values apply.
- The file only needs the keys you changed. It is layered over the defaults: nested objects are merged, and lists are replaced as a whole.
- If the JSON does not parse, Archivist silently works with the defaults. `archivist doctor` reports such an error.
- You can commit the file: the settings are shared by the team. Personal Claude Code settings — the choice of external memory and its keys — are set in `/config` and do not go into git; see [External memory](memory.md).

## Shared keys

All four platforms read these keys.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | the switch for the project: with `false`, tasks are not analyzed, and Codex, OpenCode and Antigravity do not collect material or inject knowledge. Claude Code keeps writing the activity log and deletes it without analysis at the next session start, and the rules already generated stay and keep loading. The CLI does not check this key |
| `language` | `"auto"` | the language of entries: `auto` — as in the user's prompts; otherwise, for example, `"Russian"`. `init` labels the commands it finds in Russian only if Russian is set here |
| `analyzer.idleSeconds` | `90` | how many seconds of silence after a turn count as the end of a task |
| `analyzer.minToolCalls` | `5` | the triviality threshold: a task with fewer tool calls is skipped if it had no edits, failed commands or user corrections |
| `analyzer.maxTokensPerDay` | `3000000` | the daily analysis budget in weighted tokens, see [Analysis budget](#analysis-budget) |
| `budgets.coreLines` / `budgets.coreChars` | `60` / `6000` | the `core.md` limit: beyond it, the entries with the worst usage history go to `INDEX.md` and stay available through recall |
| `budgets.pathFileLines` / `budgets.pathFileChars` | `40` / `3000` | the limit of each rule file for a part of the code. OpenCode uses the same `pathFileChars` to limit all the rules for parts of the code that it injects into a request |
| `budgets.maxContentChars` | `400` | the length of an entry's text and reason: anything longer is truncated with "…". Procedure text is up to 1500 characters, the title of any entry up to 120 |
| `rules.files` | `true` | generate rule files and skills, see [Rule files](#rule-files) |
| `rules.decisions` | `"compact"` | how decisions get into `core.md`, see [Rule files](#rule-files) |
| `privacy.excludePaths` | `.env*`, `**/.env*`, `**/secrets/**`, `**/*.pem`, `**/*.key`, `**/id_rsa*` | files that never get into the ledger or entry evidence; what reaches the model depends on the platform; see [Secrets and excluded files](privacy.md#secrets-and-excluded-files) |
| `review.expireDays` / `review.expireTasks` | `14` / `20` | an unprocessed proposal is deleted after this many days or analyzed tasks, whichever comes first. The deadlines are checked when analysis runs |

### Rule files

`rules.files: false` turns off the generation of `core.md`, the files for parts of the code and procedure skills. Files already generated are deleted on the next render, while `INDEX.md` and ADRs stay. What this changes for the agent:
- In Claude Code, knowledge reaches the agent only through recall and external memory.
- Codex, OpenCode and Antigravity still inject core into the session, and OpenCode also injects its selection of rules for the task's files: injection does not depend on this key.
- Procedures as skills disappear on all platforms.

`rules.decisions` sets how decisions look in `core.md`:
- `compact` — the title and first sentence, no longer than 120 characters;
- `full` — the full text, on one line. Long decisions then push other entries out of `core.md`.

In the files for parts of the code, decisions are always written in full. A decision's reason is only in its ADR, and the "Decisions" section in `core.md` links to the ADR files.

## Analysis budget

Analysis spends your agent's tokens, so it has a daily budget, `analyzer.maxTokensPerDay`: 3,000,000 weighted tokens.
- Input and output tokens and cache writes count in full, and cache reads with a factor of 0.1.
- Days are counted in UTC.

### Claude Code

- The budget is shared by all projects on the machine. The spending is kept in the plugin storage.
- There is no reserve. Analysis does not start once the day's spending has reached the budget. After each analysis, its actual usage is added to the day's total.
- Analysis is also postponed while the subscription's rate-limit window is at least `analyzer.maxRateLimitPercent` percent full, 90% by default.
  - `analyzer.useCredits: true` lifts this restriction for the `five_hour` and `seven_day` windows.
  - The gateway spend limit (`spend_limit`) always applies.

### Codex, OpenCode and Antigravity

- The budget is counted separately for each project. The number of calls and tokens for the day is kept in `.archivist/.local/<platform>/budget-<date>.json`.
- Before each model call, 50,000 weighted tokens and one call are reserved. After the reply, the reserve is replaced with the actual usage.
- If a call failed or did not return its usage, the reserve stays counted until the end of the day.
- The call counter never goes down: `<platform>.maxCallsPerDay` limits attempts, failed ones and retries included. A failed task is retried after 15 minutes, with at most three attempts in total.
- When the budget or the call limit is used up, the task is postponed by 15 minutes.
  - OpenCode does not start a call if the reserve does not fit into the remaining budget.
  - Codex and Antigravity start a call as long as the budget is not completely used up.

Where the usage comes from:
- **Codex** — from the Codex CLI reply. Cached input counts as a cache read.
- **OpenCode** — an estimate from the length of the request and the reply: the 2.2.5 generation API returns only text.
- **Antigravity** — from the `usage` or `stats` block in the `agy` reply. If there is no such block, the reserve stays counted.

## Platform keys

| Platform | Keys | Where they are described |
|---|---|---|
| Claude Code | `analyzer.reflect`, `analyzer.forkMaxContextTokens`, `analyzer.curateModel`, `analyzer.maxRateLimitPercent`, `analyzer.useCredits`, `apply.*`, `review.promoteOnRepeat`, `report.*` | [Claude Code: settings](claude-code.md#settings) |
| Claude Code, external memory | `memory.enabled`, `memory.project` and the personal fields in `/config` | [External memory](memory.md#commands-and-project-settings) |
| Codex | `codex.*` | [Codex: settings](codex.md#settings) |
| OpenCode | `opencode.*` | [OpenCode: settings](opencode.md#settings) |
| Antigravity | `antigravity.*` | [Antigravity: settings](antigravity.md#settings) |

`apply.autoConfidence` and `apply.autoTypes` also affect `init` on all platforms: it records the commands it finds with confidence 0.85, through the same thresholds. If you raise the threshold above 0.85 or remove `command` from `apply.autoTypes`, `init` records nothing.

## Example config.json

This is the file that `archivist init` creates:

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

To change just a few keys, list only those:

```json
{
  "language": "Russian",
  "codex": { "enabled": true }
}
```

---

[← All documentation](README.md)

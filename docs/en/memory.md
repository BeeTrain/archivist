# External memory

**English** · [Русский](../ru/memory.md) · [简体中文](../zh-CN/memory.md)

Archivist does not connect to memory systems itself. The agent saves the project's entries to the memory connected to it: an MCP server or a memory plugin. Archivist keeps the books: what is already in memory, what is waiting and what should be removed. This works the same way in Claude Code, Codex, OpenCode and Antigravity and needs no setup.

## Why

Many people use long-term memory for agents: OpenViking, mem0 and others. Other agents and other projects see the project's knowledge in such memory, not only the sessions in this repository.

The ledger `.archivist/ledger.jsonl` stays the source of truth, and memory gets a copy of it:
- new and changed entries are added there;
- entries that were deprecated are removed from there.

Without connected memory Archivist works as before: knowledge reaches the agent through the rules files and `recall`.

## How it works

1. Archivist computes two lists from the ledger: what to save and what to remove.
2. After consent and a connection check, the agent gets up to 20 items per call with `archivist memory pending --json --memory <name>`.
3. The agent saves and deletes the items with its memory tool.
4. The agent reports what was done with `archivist memory done` and `archivist memory skip`.

These steps are described for the agent in the `memory` skill. Each platform's package has it.

The books are in `.archivist/.local/agent-memory.json`, separately for each platform: agents on one machine can have different memory. For a platform it keeps the consent, the memory name, and the sent and deferred entries. The `.local/` directory is not committed to git.

What the lists include:
- **save**: active entries that are not in memory yet or that changed after they were sent;
- **remove**: sent entries that the ledger deprecated.

What the lists do not include:
- entries that lost all their evidence files;
- entries that are not in this copy of the project's ledger: another branch may have written them;
- deferred entries, that is, those the memory tool could not save or delete. A deferred save returns to the list when the entry changes.

What a memory item looks like:
- the key `archivist/<project>/<id>`, if the memory can store items under keys. The project is the `origin` address without the scheme and without `.git`, for example `github.com/beetrain/archivist`, or the value of `memory.project`;
- the text: title, the fact itself, the reason and the scope;
- the last line is the signature `Project: <project> · Archivist <id> · updated <time>`. The agent uses it to find the item and to see which version of the entry is in memory.

```text
# Mod code has no Node types

Gotcha: Typecheck it with `tsc -p tsconfig.mod.json`
Why: the mods runtime has no Node
Where: src/adapters/**

Project: github.com/beetrain/archivist · Archivist gk-1 · updated 2026-10-23T10:00:00.000Z
```

## Consent

Before the first save the agent asks once whether to save the project's knowledge to memory, and names the memory. The question is asked separately for each copy of the project and each platform, and only when you are already working with Archivist: after `triage`, `remember`, `decide`, or on a direct call of the `memory` skill. Each git worktree keeps its own consent and transfer records.

| State | How it is reached | What the agent gets |
|---|---|---|
| not asked | from the start | a reminder line after Archivist commands; the text of entries is not given out |
| yes | `archivist memory allow --memory <name>` | both lists and a line at session start |
| no | `archivist memory deny`, `archivist memory clear` | nothing except the cleanup list |
| no memory | `archivist memory none` | nothing |

- **Consent is tied to the memory name** as the agent sees it: the name of the MCP server or plugin. If the agent is about to write to memory with a different name, it asks again. After consent to a new memory the books on what was sent start over, because the new memory does not have these items. The name is case-sensitive.
- **After "no" and "no memory" there are no reminders.** To return to the question, call the `memory` skill yourself.
- **"No" after "yes" deletes nothing.** `archivist memory status` shows how many entries are left in memory. `clear` removes them.

## When the agent carries entries

- **After working with Archivist.** The commands `add`, `apply`, `edit` and `deprecate` end their output with the line `Archivist memory: …` if something is waiting and the consent is "yes" or "not asked". The `triage`, `remember` and `decide` skills check this line as the last step and run the `memory` skill.
- **At session start.** If the consent is "yes" and something is waiting, the agent gets one line: how many entries are waiting and which skill carries them.

| Platform | Where the session-start line goes |
|---|---|
| Claude Code | into the session-start context; the status line shows `· N for memory` |
| Codex | into the context of the `SessionStart` hook, after `core.md` |
| OpenCode | into the text the plugin adds before the model request, while something is waiting |
| Antigravity | into the message of the `SessionStart` hook, after `core.md` |

In one call the skill carries one batch, up to 20 items. The rest waits for next time.

In Claude Code, entries applied by the background analysis go to memory later: after the next `triage`, `remember`, `decide`, a direct call of the skill, or at the start of the next session.

## Commands

| Command | What it does |
|---|---|
| `archivist memory`, `archivist memory status` | whether carry-over is on in the project, the consent and memory name, how many entries are in memory, waiting, to remove and deferred |
| `archivist memory pending [--memory <name>] [--json] [--retry]` | consent, memory name, and counts. A matching name also returns a batch of entries to save and keys and signatures for removals |
| `archivist memory done <mark…>` | mark what was done |
| `archivist memory skip <mark…>` | defer what the memory tool cannot do |
| `archivist memory allow --memory <name>` | record the consent and the memory name |
| `archivist memory deny` | record a refusal |
| `archivist memory none` | record that no memory is connected to the agent |
| `archivist memory clear` | record a refusal and start the cleanup |

- **Mark.** Copy the `mark` from `pending` verbatim. It applies to the same checkout, platform, and consent. If a confirmed save is now out of date or retired, Archivist tracks the old copy and queues an update or removal. If consent changes after an external operation but before `done`, Archivist accounts for the result for that same destination. A late save can still be cleaned up, and a late removal puts an active entry back in the save queue if consent was renewed.
- **Name and consent check.** Without `--memory` or when the name differs, `pending` returns metadata only. Save text requires consent. Cleanup keys are available for the named memory only.
- **`--retry`** returns the deferred entries to the lists.
- **Cleanup.** After `clear`, call `pending` with the matching `--memory` to get keys, signatures and known versions for both confirmed and issued saves. This lets the agent check possible copies after a lost acknowledgment. The agent leaves newer external versions in place, such as versions written by another checkout. `done` takes a removed entry out of the inventory. `skip` defers the removal and keeps it tracked. A repeated `clear` retries deferred removals.
- **Skill.** `memory` without an argument carries one batch. With the argument `retry` it takes the deferred entries too, with the argument `clear` it removes everything saved from memory and goes through all batches to the end.
- **In Claude Code** the command `/archivist memory` shows the same status. The skill is called as `/archivist:memory`.

The commands `allow`, `deny`, `none` and `clear` record the person's answer. The agent runs them after your answer, but you can run them by hand too.

## What goes to memory

- The text of entries goes to memory: title, content, reason, scope and signature. Secrets are masked earlier, when written to the ledger.
- Reports, metrics, prompts and replies do not go to memory.
- Archivist does not access memory and sends no queries to it. The agent composes the queries when it looks for an existing item during transfer or cleanup.
- While the consent is not "yes", no `archivist memory` command gives the agent the text of entries.

## What Archivist does not guarantee

The model carries the entries, not code, so the guarantees are weaker than with a direct connection:

- **Delivery.** If the agent did not run the skill, the entries wait. `archivist memory status` and `archivist health` show how many.
- **Verbatim text.** The skill requires saving the text word for word and turning off fact extraction, but the model and its memory tool carry this out.
- **Deletion.** If the memory tool cannot delete, the entry is deferred and stays in memory. Cleanup checks external memory as it exists at the time of the lookup. A save already in flight can finish later. If its acknowledgment is lost, check memory again after other transfer sessions have finished.
- **Storage location.** The agent's memory decides where the entries go. If cloud memory is connected to the agent, after your "yes" the project's entries go to that cloud. Archivist does not know where the memory stores data and does not check this.
- **Reading.** Background analysis and `recall` use local Archivist data. `recall` search queries stay local.
- **The way back.** Edits that other agents made in memory do not return to the ledger.

## If memory was connected later or changed

Call the `memory` skill.

- **Connected later.** If the agent recorded "no memory" earlier, there will be no reminders. The skill checks again, finds the memory and asks for consent.
- **Changed.** The agent sees that the memory name differs from the recorded one and asks again. After "yes" all entries go to the new memory. The items in the previous memory stay, and Archivist no longer counts them. To remove them, call the `memory` skill with the argument `clear` before the change.
- **Disconnected.** The agent finds no memory and records "no memory". The books on what was sent are kept in case the memory comes back.

## Moving from the direct connection

Earlier versions of Archivist connected to OpenViking and mem0 themselves, from Claude Code. This code is gone.

- The plugin fields in `/config` (memory system, address, key and the list of projects for the cloud) and the commands `/archivist memory sync`, `clear`, `on` and `off` are removed. `/archivist memory` now shows the status.
- The items that the previous version wrote stay in memory. If you want the code to delete them, run `/archivist memory clear` before updating.
- After the update the files `.archivist/.local/memory-<store>.json` are not read. `archivist memory status` reminds you in one line that items of the previous version may have stayed in memory.
- The previous items carry the same signature. If the same memory is connected to the agent, the skill finds them and marks them as saved, writing nothing.

## Project settings

In `.archivist/config.json`:

```json
{
  "memory": {
    "enabled": true,
    "project": "auto"
  }
}
```

- **`memory.enabled`**: `false` turns carry-over off in this checkout. `pending` then answers with the reason and empty lists, and after `clear` with the reason and the cleanup list. There are no reminder lines. The commands `allow`, `deny`, `none` and `clear` keep working, so that you can answer the question and clean up memory. The default is `true`: the consent protects from carry-over without your knowledge.
- **`memory.project`** sets the project name in keys and signatures. `auto` uses `origin`, or `local/<folder>` without a remote. The approved destination keeps its existing project name so its copies can still be found and removed. To change it, clear the entries under the old keys and allow transfers again.
- **`enabled: false`** turns Archivist off in the project entirely, together with carry-over to memory.

---

[← All documentation](README.md)

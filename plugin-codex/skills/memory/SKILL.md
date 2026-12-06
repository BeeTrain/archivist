---
name: memory
description: Carry Archivist's project knowledge to the memory connected to this agent — save new and changed entries, remove retired ones. Use when an Archivist command ends with a line starting "Archivist memory:", when the session starts with that line, or when the user asks to save, sync or clear project knowledge in memory.
argument-hint: "[retry|clear]"
---

Carry Archivist's entries to the memory system connected to you. Archivist keeps the books: what is in memory, what waits, what must go. You do the saving with your own memory tool.

A memory here is a connected system that other agents or projects read: an MCP server or a memory plugin. Your own note files for this project do not count.

Argument: the user's request (retry, clear, or nothing).

1. Get the work:

```bash
"${PLUGIN_ROOT}/bin/archivist" memory pending --json
```

   With the argument `retry`, add `--retry`. With the argument `clear`, first run `"${PLUGIN_ROOT}/bin/archivist" memory clear`.

   If `enabled` is false and `clearing` is false, say the `reason` in one line and stop.

2. Settle which memory, and whether you may use it. When `clearing` is true, skip this step and use the memory named in `memory`; if it is not connected, say so and stop: mark nothing.
   - No memory system is connected: run `"${PLUGIN_ROOT}/bin/archivist" memory none`, say so in one line and stop.
   - A memory is configured but does not answer: mark nothing, say so and stop.
   - Several are connected: ask the user which one to use.
   - `consent` is `no` or `none` and the user did not call this skill themself: stop and say nothing.
   - Ask the user once, naming the memory, whether to save this project's knowledge there, when `consent` is `unasked`, when the memory you would use is not the one in `memory`, or when the user called this skill themself while `consent` is `no` or `none`. On a yes run `"${PLUGIN_ROOT}/bin/archivist" memory allow --memory "<name>"`, with the name of the MCP server or plugin exactly as you see it, and get the work again. On a no run `"${PLUGIN_ROOT}/bin/archivist" memory deny` and stop.
   - `waiting` is 0: say in one line that nothing waits and stop.

3. Save. For each item in `save`, look in memory for an item with its `key`, or one whose last line starts with its `signature`:
   - found, with the same `updated` as the last line of `text`: write nothing;
   - found, older: replace it with `text`;
   - not found: add `text` under `key`. If the tool has no keys of its own, add `text` as it is: its last line is how the item is found again.

   Save `text` word for word. If the tool has a mode that extracts or rewrites facts, turn it off. If the tool separates personal from shared memory, use the project's shared memory. Search for the whole batch in one query when the tool allows it.

4. Remove. For each item in `remove`, find the memory item with that `key`, or one whose last line starts with its `signature`, and delete it, if the tool can delete.

5. Report what happened:

```bash
"${PLUGIN_ROOT}/bin/archivist" memory done <mark> <mark> …
"${PLUGIN_ROOT}/bin/archivist" memory skip <mark> <mark> …
```

   `done` takes the marks of what is now true in memory: saved, found up to date, deleted, or absent after you looked for it by `key` and by `signature`. Each item carries its own `mark`. `skip` takes the marks of what the tool cannot do: it has no delete, or it refuses the same item again. After a connection error stop: do not try the rest and skip nothing, it waits for next time.

6. One batch per call: do not fetch the next one. The argument `clear` is the exception: repeat steps 1, 4 and 5 until `remove` is empty.

7. End with one line: how many were saved, removed and deferred, and how many still wait (`more`).

Never edit `.archivist/` by hand.

Resolve the installed plugin root from this skill’s location (two directories above its folder). Use that absolute path if PLUGIN_ROOT is not present in the shell. Do not guess the cache path.

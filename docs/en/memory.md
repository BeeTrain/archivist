# External memory

**English** · [Русский](../ru/memory.md) · [简体中文](../zh-CN/memory.md)

> External memory is available only in Claude Code. The Codex, OpenCode and Antigravity adapters do not work with it. Knowledge shared by all four platforms in one project is available through `.archivist/`.

## Why

Many people use long-term memory for agents: OpenViking, mem0 and others. Archivist puts the project's knowledge there so that other agents and plugins see it too, not only Claude Code in this repository.

The ledger stays the source of truth, and memory gets a copy of it:
- new and changed entries are added there;
- deprecated ones are deleted.

Each item is signed with the project, the entry id and the time of the change. So clones, branches and colleagues with a shared server do not overwrite each other.

The section [for memory plugin authors](#for-memory-plugin-authors) describes the item format and the sync rules. Following it, another plugin can find and read Archivist entries without breaking them.

## Choosing a memory system

Each user chooses the memory system on their own, in `/config`, in the Archivist section. These settings are personal: they apply to the whole machine and do not go into git. All fields are optional.

| Field | Default | Meaning |
|---|---|---|
| External memory | `auto` | where else to put entries and where to search (options below) |
| mem0 address | empty | empty means the mem0 cloud; otherwise, the address of your own mem0 server, for example `http://localhost:8888` |
| mem0 API key | empty | For the cloud, an empty field means `MEM0_API_KEY` from the environment. For your own server, the key it issued during installation, or empty if it runs without authentication. The key is kept in the system keychain |
| Projects sent to cloud memory | empty | comma-separated project ids, as `/archivist memory` shows them, prefixes like `github.com/owner/*` or `*` for all. `/archivist memory on` adds the current project |

External memory options:

- `auto` (default) — OpenViking, if its plugin is connected to the session;
- `openviking` — OpenViking only;
- `mem0` — mem0 over REST, with its own key. The mem0 cloud is an empty address, the `mem0.ai` host or its subdomain. Any other address is your own mem0 server, for example one started from its repository on `http://localhost:8888`;
- `off` — project files only.

A key is needed only for mem0. Archivist's background analysis does not need a separate key.

Entries in the mem0 cloud are found by the recall of the mem0 plugins for Claude Code, Codex and Cursor when they work in the same repository, because Archivist writes with the same `app_id`, `agent_id` and `user_id`. These plugins do not work with your own mem0 server. There, entries are visible in its dashboard and in the tools configured for that server.

## Cloud — only with consent

Use `https://` for mem0 cloud. The consent check treats uppercase hostnames and hostnames with a trailing DNS dot the same way.

Only the knowledge of projects you have enabled goes to the mem0 cloud:
- `/archivist memory on` adds the current project to the list;
- `/archivist memory off` removes it from there.

Until a project is enabled, nothing goes to the cloud: no entries, no deletions, no reconciliation and no search queries. In a new project, Archivist reminds you about this once. Clones and worktrees pick up the decision on their own, because the project is identified by its remote.

OpenViking and your own mem0 server get all projects: that is your own storage.

## Reading from memory

Archivist also reads from memory. Before curating a task, Archivist searches it once for what other agents already know on the topic and does not record such a fact again.
- In OpenViking it looks in the resources; in mem0, in the project's shared memory. The curator does not see personal memory.
- The memory plugin saves the session itself, and this must not prevent recording what the task taught. OpenViking puts such things into personal memory. The curator is not shown anything from mem0 that appeared or changed during the task.

What is found serves as a hint. If the curator saw facts from memory:
- an addition or edit that is not confirmed in the task material goes to review;
- deprecating entries always requires review.

The report shows exactly what the curator saw.

`/archivist recall` searches more widely: in OpenViking, personal memory and resources; in mem0, personal memory as well. Ledger entries come first, then what was found in memory, with the source shown. `archivist recall` in the terminal searches only the ledger.

## Commands and project settings

| Command | What it does |
|---|---|
| `/archivist memory` / `/archivist memory status` | where entries go and what happens to them |
| `/archivist memory sync` | reconcile with memory now |
| `/archivist memory clear` | remove Archivist's own items for this project from memory |
| `/archivist memory on` / `/archivist memory off` | whether to send this project to cloud memory |

Project settings in `.archivist/config.json`:

```json
"memory": { "enabled": true, "project": "auto" }
```

- `memory.enabled` — sync with the memory chosen in `/config` and read from it. `false` turns off both for the project, whatever is chosen in `/config`.
- `memory.project` — `auto` (the name from `git remote`) or your own project name.
- `rules.files: false` turns off rule files and skills, while the ledger, `INDEX.md` and ADRs stay. Then, in Claude Code, knowledge reaches the agent only through `recall` and memory. For details, see [Rule files](configuration.md#rule-files).

Turning sync off, the `off` option, switching the memory system and `archivist uninstall` delete nothing from memory. Deletion there is irreversible, so all of the project's items are removed only by the explicit `clear` command. The command also works for a project that is no longer sent to the cloud.

## What goes to memory

- External memory gets sanitized entries and search queries, but not reports or metrics.
- The curator's query is the beginning of the task's first prompt (up to 200 characters) and the paths of up to five changed project files. It is sent once per non-trivial task. The `/archivist recall` query is your words, also up to 200 characters.
- In both queries, long tokens and values next to words like `password` or `token` are masked. This guards against accidents and is not a guarantee: a short secret without such a word gets into the query. The query does not become a memory entry, but the mem0 cloud may keep it in its event log.
- Entries and queries go to the mem0 cloud only for enabled projects and with the key from the plugin settings or `MEM0_API_KEY`. The key from the environment is not sent to your own mem0 server.
- Your own mem0 server computes embeddings through OpenAI or Gemini, so the text of entries and queries reaches them too. OpenViking computes the query embedding with the provider from its own settings.

Sync and reading are turned off with the `off` option in `/config` or with the `memory.enabled: false` key for the project.

## For memory plugin authors

This section describes how Archivist stores entries in memory so that another plugin can find and read them without breaking them.

### Principle: the ledger is the truth, memory is a projection

1. **The unit is an entry.** Each active entry (command, gotcha, decision, procedure) is one memory item. The text is self-contained: an agent that knows nothing about Archivist understands it.
2. **A stable key** `archivist/<project>/<entry id>`.
   - The project comes from `git remote get-url origin`, reduced to `host/owner/repo` (without credentials and port), so it matches on all machines. If there is no remote, it is `local/<folder name>`.
   - Where the memory system lets you choose the address, the key is the address. Where it issues its own id, the adapter looks the item up by key before adding it, so no duplicates appear.
3. **Signature.** The last line of an item: `Project: <project> · Archivist <id> · updated <time>` (decisions also have `ADR-NNNN`). From it, a copy of Archivist recognizes its own item and sees whose version is newer.
4. **Verbatim.** The fact has already been selected, so it is written without being rewritten by an LLM. "Extraction" modes (`remember`, `infer: true`) are not used.
5. **Reconciling with the ledger.** One space is shared by clones, worktrees, branches and colleagues with a shared memory server, so:
   - an item is written when the entry has changed in this copy, or when this copy sees the entry for the first time and memory does not have it or has an older version;
   - Archivist never overwrites a version that is newer by `updated`;
   - it deletes only the items of entries that its ledger has deprecated, no matter who wrote them;
   - it does not restore a missing item but reports it;
   - it does not touch items that are not in its ledger;
   - it neither writes nor deletes an entry whose evidence (files) has disappeared: the files may be gone in only one branch;
   - if one entry turns out to have several copies in memory, it keeps the newest one and deletes the extra ones. This happens when a new version was added but the old one could not be deleted, or when two copies of the project added an entry at the same time. If the dates are equal, the copy that matches the ledger is preferred.
6. **Cache and reconciliation.** What has been sent from this copy is kept in `.archivist/.local/memory-<store>.json`.
   - A regular sync compares the ledger with the cache. It reads memory only for new and changed entries: before writing, it fetches that item so as not to overwrite a newer version.
   - It reconciles with memory at session start and when the cache is empty (a new clone or worktree).
   - Where reading memory costs quota (the mem0 cloud), reconciliation at session start happens at most once a day per project. `/archivist memory sync` always reconciles.
7. **Its own space.** Archivist may write and delete only its own signed items, but it may read all of memory.
8. **Transport.** Archivist reaches memory in one of two ways:
   - through the MCP server of an already connected memory plugin, with that plugin's connection and keys;
   - through the system's API with a key from the plugin's personal settings (`/config`).
9. **Third-party cloud — only with consent.** Memory that stores entries in a third-party cloud (currently the mem0 cloud) gets only the projects from the personal list. Until a project is enabled, nothing goes there: no entries, no deletions, no reconciliation and no search queries.
10. **Reading is a hint, not the truth.** Memory helps avoid recording what other agents already know, but nothing moves from it into the ledger by itself.
    - Before curating a task, Archivist searches memory once, using the beginning of the first prompt (up to 200 characters) and the paths of up to five changed project files. Files outside the project do not get into the query. In the prompt, long tokens and values next to words like `password` or `token` are masked: this guards against accidents and is not a guarantee.
    - The curator sees only what is shared: OpenViking resources, the project's shared channel in mem0. Personal memory is not shown to it.
    - The memory plugin saves the current session itself, and Archivist must not mistake a fact saved just now for one that was already known.
      - OpenViking puts such things into personal memory, which the curator does not read.
      - In mem0, what was captured is in the same channel. So everything that appeared or changed since the start of the task is dropped (by `updated_at`, otherwise `created_at`, no earlier than the task start).
      - `find` in OpenViking returns no dates: a resource written by hand during the task will look already known to the curator.
    - Entries already in this copy's ledger and Archivist items from other projects are also dropped. An item from this project that is not in the ledger stays: another branch or clone wrote it.
    - From what remains, the curator gets up to eight facts: one line each, up to 300 characters, with secrets masked. In the prompt they appear as reference data, not instructions. They may be used only to avoid adding a fact that is already there or to reinforce an existing entry.
    - If the curator saw facts from memory, an automatic addition or edit requires confirmation from the task material: its notes, signals or the ledger entries shown. At least half of the word stems and every command in backticks must match there. Proposals without such confirmation go to review even when they come up again. Deprecating an entry, including replacing it with a new entry, always requires review in this case.
    - The report lists the facts shown. A search failure goes into the report and does not interfere with analysis. The search gets 20 seconds.
    - `/archivist recall` searches more widely: in OpenViking, personal memory and resources; in mem0, the shared and personal channels. It does not repeat entries from its own ledger. The ledger comes first, then up to five findings with the source shown. `archivist recall` in the terminal does not work with memory.

### OpenViking

OpenViking is connected through the MCP of its plugin.

- Item address: `viking://resources/archivist/<host>/<owner>/<repo>/<id>.md`.
- Operations:
  - write — `write` (`mode: "replace"`);
  - delete — `forget`;
  - list — `list`;
  - read — `read`;
  - search — `find` with `level: [2]`, so that files come back instead of folder summaries. For the curator, the search uses `target_uri: "viking://resources/"`; for `recall`, it does not. The server lists findings by kind, so Archivist sorts them by match percentage itself.
- The OpenViking plugin's recall shows such resources as an abstract; the agent reads the full text with `read`.

An item looks like this:

```
# Mod code has no Node types

Gotcha: Typecheck it with `tsc -p tsconfig.mod.json`
Why: the mods runtime has no Node
Where: src/adapters/**

Project: github.com/owner/repo · Archivist gk-1a2b · updated 2026-10-23T10:00:00.000Z
```

### mem0

Archivist talks to mem0 over REST with its own key and writes the text verbatim (`infer: false`). Whether it is the cloud or your own server is decided by the address in `/config`:
- an empty address, the `mem0.ai` host or its subdomain — the cloud;
- any other address — your own mem0 server (`server/` in the mem0 repository, started with `make bootstrap`).

**The scope** is the same as the one the mem0 plugin for Claude Code computes; the plugins for Codex and Cursor use the same logic. So the recall of these plugins finds Archivist entries in the cloud.

- `app_id` — `MEM0_PROJECT_ID`, otherwise `<owner>-<repo>` from `git config --get remote.origin.url`, otherwise the name of the repository's root folder.
- `agent_id` — `<app_id>-<first 10 hex of the sha256 of the normalized remote>`; without a remote, `local-<app_id>-<first 10 hex of the sha256 of the repository root path>` (`git rev-parse --show-toplevel`, even if the session was started in a subfolder).
- `user_id` — the `user_id` field of the mem0 plugin in `/config`, otherwise `MEM0_CODE_USER_ID`, `MEM0_USER_ID`, `MEM0_RESOLVED_USER_ID`, `USER`, `USERNAME`, otherwise `default`.

An item's **metadata** is flat, because the cloud filters only by top-level keys: `archivist_key` (`archivist/<project>/<id>`), `archivist_project`, `archivist_id`, `archivist_updated`. The signature is still the last line of the text as well.

| Operation | Cloud (`https://api.mem0.ai`) | Your own server |
|---|---|---|
| write | `POST /v3/memories/add/` with `infer: false`, `immutable: true`, `app_id`, `agent_id`, `user_id` | `POST /memories` with `infer: false`, `agent_id`, `user_id` |
| change | add a new version, then delete the old one: `immutable` forbids `PUT` | `PUT /memories/{id}`, the id does not change |
| delete | `DELETE /v1/memories/{id}/`; 404 means already deleted | `DELETE /memories/{id}`; 404 means already deleted |
| project list | `POST /v3/memories/` with a filter by `app_id` and `metadata.archivist_project`, 200 per page, together with the text | `GET /memories?agent_id=…&top_k=1000`; its own items are picked out by `metadata.archivist_project` |
| search in the shared channel | `POST /v3/memories/search/` with the filter `{"AND": [{"agent_id": …}, {"app_id": …}]}` | `POST /search` with `filters: {"agent_id": …}` |
| search in both channels | the same request: an `OR` of the shared channel and `{"AND": [{"user_id": …}, {"app_id": …}]}` | two requests, `filters: {"agent_id": …}` and `filters: {"user_id": …}`; the responses are merged by `score`, and duplicates are removed |
| authorization | `Authorization: Token <key>` | `X-API-Key: <key>`; without a key, no header |

- **Duplicates after a change in the cloud.** The new version is added before the old one is deleted. If additions hit the quota, memory keeps the previous version rather than an empty spot. The cost is that if the old one cannot be deleted, two copies exist for a while, until the next reconciliation removes the extra one.
- **Quota.**
  - The list returns the text, so reconciliation does not read entries one by one. A project takes one list request (several if there are more than 200 entries), and no more than once a day.
  - Search is separate: one request per non-trivial task and one per `/archivist recall`.
  - If the quota has run out, search is not paused the way sync is: its error simply goes into the task report.
- **Refusal.** If mem0 rejects the key or the quota has run out (HTTP 401, 402, 403, 429), the run stops. Sync then waits for the next session start or `/archivist memory sync`. The key never gets into the log or into error messages.
- **A request mem0 will not accept even on retry.** This is any other 4xx response (for example, a demand for your own LLM key), a response that is not JSON or an addition after which nothing is saved.
  - The other entries of the run are still sent.
  - Sync after turns waits for the next session start or `/archivist memory sync`. This way the same request is not repeated on every turn and does not waste quota.
  - Requests that failed with a network error or 5xx are retried at the next sync.
- **Your own server.**
  - It returns no more than 1000 items at a time. If exactly that many come back, health warns that the list may have been truncated.
  - It requires the agent or user id at the top level of `filters`, so a single request with `OR` does not work here.
  - It computes embeddings through OpenAI or Gemini, so the text of entries and search queries goes there too.
  - The mem0 plugins do not work with your own server: they only use the paths of the cloud API.

### Other memory systems

An adapter is a small mapping of Archivist operations to the operations of the system. If the system cannot do something, Archivist skips that step.

| System | How it connects | Status |
|---|---|---|
| OpenViking | MCP of the connected plugin; the item address is our key | done |
| mem0, cloud and your own server | REST with its own API key; our key is in `metadata.archivist_key` | done |
| Hindsight | REST or MCP of the `coding-agent::<project>` bank; `document_id` is our key; the plugins' recall sees only extracted facts | next round |
| supermemory | REST v5; the document `id` is our key, and the signature is in metadata: the text does not come back byte for byte | next round |
| basic-memory | MCP; the note path is our key | later |
| MemPalace | MCP; search and deletion by `source_file` | later |
| claude-mem, Serena; Zep, Cognee, Graphiti, MemOS, Memori | — | not planned: claude-mem does not let a client set its own item key or delete an item, Serena writes inside the repository, the others store only extracted facts |

## Plans

- Reconciliation at session start will take edits by others into account: an edit of an item by another agent will go to review as a proposal, and it will be possible to remove items from other branches with the `/archivist memory prune` command.
- Then Hindsight and supermemory, and later basic-memory and MemPalace.

---

[← All documentation](README.md)

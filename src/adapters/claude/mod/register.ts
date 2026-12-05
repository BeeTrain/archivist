// Archivist for Claude Code, as a mod: journals each task, analyses it once the session goes quiet,
// writes the knowledge back into the project and reports what it learned.
//
// Bundled by scripts/build.mjs into plugin/hooks/register.js. Rules of the mods runtime that shape this file:
//   - no Node: every outside effect goes through `$`;
//   - `$` may only be passed to functions declared at the top level of this file;
//   - work that must outlive a hook's dispatch runs on `$.clock.after`; a module reload drops timers,
//     so the open task is kept in `$.store` after every turn and picked up again on `session.start`.
import type { On, PluginOptions } from 'claude-code'
import { mentionsExcluded } from '../../../core/capture.js'
import { DEFAULT_CONFIG, loadConfig, type Config } from '../../../core/config.js'
import { PATHS, joinPath, relPath, withLocalIgnored, type Io, type Llm, type LlmReply } from '../../../core/io.js'
import { activeEntries, loadState } from '../../../core/ledger.js'
import { isExcluded, redact } from '../../../core/privacy.js'
import { applyProposals, deprecateEntry, describeOp, editEntry, editFromOptions, listProposals, pick, reviewText, skipProposals } from '../../../core/review.js'
import { parseOptions, splitArgs } from '../../../core/args.js'
import { healthText, memoryLines, recallText, statsText } from '../../../core/maintenance.js'
import { clearMemory, loadMemoryCaches, memoryOutcomeText, memoryPaused, memoryUpToDate, projectId, syncMemory, type MemoryStore, type SyncMode } from '../../../core/memory.js'
import { findOpenVikingServer, openVikingStore, type McpCall } from '../../../core/memory-openviking.js'
import { mem0Scope } from '../../../core/mem0-scope.js'
import { memoryLane } from '../../../core/memory-lane.js'
import { openMemoryReader, recallAcross, type MemoryReader } from '../../../core/memory-search.js'
import { mem0CloudStore, mem0ServerStore, mem0StoreName, mem0Transport, type Fetcher, type Mem0Auth } from '../../../core/memory-mem0.js'
import {
  CLOUD_PROJECTS_OPTION,
  cloudAllowedBy,
  memorySyncBlock,
  placeMemory,
  readMemoryOptions,
  storeNameFor,
  withCloudProject,
  withoutCloudProject,
  type MemoryChoice,
  type MemoryPlace,
} from '../../../core/memory-choice.js'
import { logKey, withLine } from '../../../core/log.js'
import { countsText, shouldRecount, type StatusKind } from '../../../core/status.js'
import { truncate } from '../../../core/text.js'
import { addUsage, emptyUsage, weightedTokens, type Message, type Segment, type ToolEvent, type Usage } from '../../../core/types.js'
import { analyzeSegment } from '../../../analyzer/pipeline.js'
import { afterFailure, MAX_FAILURES } from '../../../core/attempts.js'
import { holdOf, type RateLimit } from '../../../core/hold.js'
import { noticeText, statusLine } from '../../../analyzer/report.js'

const SEG_KEY = 'archivist:seg:'
const BUDGET_KEY = 'archivist:budget:'
const LAST_KEY = 'archivist:last:'
const CLOUD_HINT_KEY = 'archivist:cloud-hint:'
/** Wait before trying again when a budget or rate limit held the analysis back. */
const RETRY_MS = 15 * 60_000
const BUSY_RETRY_MS = 60_000
const FORK_TIMEOUT_MS = 120_000
const MEMORY_CHECK_AFTER_START_MS = 5_000

interface StoredSegment {
  root: string
  seg: Segment
  failures?: number
}

/** One store key per task, so a task waiting for analysis is never overwritten by the next one. */
const segKey = (s: Segment): string => `${SEG_KEY}${s.session}:${s.id}`

interface ModUsage {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

const toUsage = (u: ModUsage | undefined): Usage => ({
  input: u?.input_tokens ?? 0,
  output: u?.output_tokens ?? 0,
  cacheRead: u?.cache_read_input_tokens ?? 0,
  cacheWrite: u?.cache_creation_input_tokens ?? 0,
})

const today = (): string => new Date().toISOString().slice(0, 10)

/** What the journal keeps of a tool call: its target, never its content; nothing at all for an excluded file. */
const toolTarget = (root: string, tool: string, input: unknown, exclude: string[]): string | undefined => {
  const i = (input ?? {}) as Record<string, unknown>
  const v = i.file_path ?? i.notebook_path ?? i.command ?? i.pattern ?? i.path ?? i.url
  if (typeof v !== 'string') return undefined
  if (tool === 'Bash') return mentionsExcluded(v, exclude, root) ? undefined : truncate(redact(v.replace(/\s+/g, ' ').trim()).text, 200)
  const rel = relPath(root, v)
  return isExcluded(rel, exclude) ? undefined : rel
}

// ── state of this module copy (reset on reload; the open segment is restored from $.store) ──
let root = ''
let session = ''
let cfg: Config = DEFAULT_CONFIG
let seg: Segment | undefined
let idle: { cancel: () => void } | undefined
let analysing = false
let notice: string | undefined
let ownTurnPending = false
/** The status line as last set, and what kind of message it is (see core/status.ts). */
let lastStatus: string | undefined
let statusKind: StatusKind | undefined
const ownTurns = new Set<string>()
let memoryOptions = readMemoryOptions({})
const memoryTurns = memoryLane()

const newSegment = (): Segment => ({
  id: Date.now().toString(36),
  session,
  startedAt: Date.now(),
  prompts: [],
  answers: [],
  turns: [],
  tools: [],
  rulesLoaded: [],
})

function makeIo($: any, base: string): Io {
  const abs = (p: string) => joinPath(base, p)
  return withLocalIgnored({
    root: base,
    async read(p, maxBytes) {
      const file = abs(p)
      if (!(await $.fs.exists(file))) return undefined
      if (maxBytes !== undefined) {
        const info = await $.fs.stat(file)
        if (info.kind !== 'file' || info.isLink || info.size > maxBytes) return undefined
      }
      return await $.fs.read(file)
    },
    async write(p, text) {
      // $.fs.write creates missing directories itself.
      await $.fs.write(abs(p), text)
    },
    async remove(p) {
      // $.fs has no delete: the generated file goes through the shell.
      await $.process.run(['rm', '-f', abs(p)])
    },
    async removeEmptyDir(p) {
      // rmdir refuses a directory that still holds anything: only an emptied one goes.
      await $.process.run(['rmdir', abs(p)])
    },
    async exists(p) {
      return await $.fs.exists(abs(p))
    },
    async list(dir, kind) {
      if (!(await $.fs.exists(abs(dir)))) return []
      const entries = (await $.fs.list(abs(dir))) as { name: string; kind: string }[]
      return entries.filter((e) => !kind || e.kind === kind).map((e) => e.name)
    },
    async entries(dir) {
      try {
        const entries = (await $.fs.list(abs(dir))) as { name: string; kind: string }[]
        return entries.filter((e) => e.kind === 'file' || e.kind === 'dir').map((e) => ({ name: e.name, dir: e.kind === 'dir' }))
      } catch {
        return []
      }
    },
    mutex: {
      async claim(p) {
        await $.process.run(['mkdir', '-p', abs(p).replace(/\/[^/]+$/, '')])
        return (await $.process.run(['mkdir', abs(p)])).exitCode === 0
      },
      async age(p) {
        try {
          return Date.now() - (await $.fs.stat(abs(p))).mtimeMs
        } catch {
          return undefined
        }
      },
      async release(p) {
        await $.process.run(['rmdir', abs(p)])
      },
      async sleep(ms) {
        await $.clock.sleep(ms)
      },
    },
  })
}

/** Diagnostics kept in the mod's store, one log per project (`/archivist log`): the analysis runs where no one watches. */
async function log($: any, project: string, line: string): Promise<void> {
  const key = logKey(project)
  await $.store.set(key, withLine((await $.store.get(key)) as string[] | undefined, line, new Date()))
}

function makeLlm($: any, config: Config): Llm {
  const reply = (r: any): LlmReply =>
    r.isAnswered ? { ok: true, text: r.text, usage: toUsage(r.usage) } : { ok: false, reason: String(r.reason), usage: toUsage(r.usage) }
  return {
    async reflect(prompt) {
      // fork takes no time limit of its own; a hung call would hold the analysis lock forever.
      const timeout = $.clock.sleep(FORK_TIMEOUT_MS).then(() => ({ isAnswered: false, reason: 'timeout' }))
      return reply(await Promise.race([$.model.fork({ prompt }), timeout]))
    },
    async complete({ system, prompt, maxTokens }) {
      return reply(
        await $.model.complete({
          model: config.analyzer.curateModel,
          system: [{ text: system, cache: true }],
          prompt,
          maxTokens,
          timeoutMs: 120_000,
        }),
      )
    },
  }
}

async function saveSegment($: any): Promise<void> {
  if (seg) await $.store.set(segKey(seg), { root, seg } satisfies StoredSegment)
}

async function dropSegment($: any): Promise<void> {
  idle?.cancel()
  idle = undefined
  if (seg) await $.store.delete(segKey(seg))
  seg = undefined
}

async function readMessages($: any): Promise<Message[]> {
  const list = (await $.session.messages()) as any[]
  return list.map((m) => ({
    role: m.role,
    text: m.text ?? '',
    toolUses: (m.toolUses ?? []).map((t: any) => ({ tool: t.tool, input: t.input ?? {}, isError: t.isError, text: t.text })),
  }))
}

function showStatus($: any, text: string | undefined, kind: StatusKind): void {
  lastStatus = text
  statusKind = kind
  $.ui.status(text)
}

async function refreshStatus($: any, io: Io): Promise<void> {
  const state = await loadState(io)
  const n = activeEntries(state.entries).length
  const queued = (await listProposals(io)).length
  showStatus($, countsText(n, queued), 'counts')
}

function mcpCaller($: any, server: string): McpCall {
  return async (tool, args) => {
    const reply = await $.mcp.call(server, tool, args)
    const blocks = (reply.content ?? []) as { type: string; text?: string }[]
    return { text: blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n'), isError: Boolean(reply.isError) }
  }
}

async function openVikingServer($: any): Promise<string | undefined> {
  const usage = await $.session.usage({ breakdown: 'summary' })
  return findOpenVikingServer((usage.context?.breakdown?.mcpTools ?? []) as { name: string; serverName: string }[])
}

async function gitOutput($: any, base: string, args: string[]): Promise<string | undefined> {
  const run = await $.process.run(['git', '-C', base, ...args])
  return run.exitCode === 0 ? String(run.stdout ?? '').trim() || undefined : undefined
}

async function optionRow($: any, key: RegExp): Promise<{ key: string; value: unknown } | undefined> {
  return ((await $.config.list()) as { key: string; value: unknown }[]).find((row) => key.test(row.key))
}

async function mem0UserIds($: any): Promise<(string | undefined)[]> {
  const option = (await optionRow($, /^mem0(@.*)?\.user_id$/))?.value
  return [
    typeof option === 'string' ? option : undefined,
    await $.env.get('MEM0_CODE_USER_ID'),
    await $.env.get('MEM0_USER_ID'),
    await $.env.get('MEM0_RESOLVED_USER_ID'),
    await $.env.get('USER'),
    await $.env.get('USERNAME'),
  ]
}

function mem0Fetcher($: any): Fetcher {
  return async (url, init) => {
    const reply = await $.http.fetch(url, init)
    return { status: reply.status, text: String(reply.text ?? '') }
  }
}

async function mem0Store($: any, base: string, choice: Extract<MemoryChoice, { kind: 'mem0' }>, project: string): Promise<MemoryStore> {
  const scope = await mem0Scope({
    rawRemote: await gitOutput($, base, ['config', '--get', 'remote.origin.url']),
    root: base,
    topLevel: await gitOutput($, base, ['rev-parse', '--show-toplevel']),
    projectIdEnv: await $.env.get('MEM0_PROJECT_ID'),
    userIdCandidates: await mem0UserIds($),
  })
  const auth: Mem0Auth | undefined = !choice.key
    ? undefined
    : choice.cloud
      ? { header: 'Authorization', value: `Token ${choice.key}`, secret: choice.key }
      : { header: 'X-API-Key', value: choice.key, secret: choice.key }
  const http = mem0Transport(mem0Fetcher($), choice.base, auth)
  return choice.cloud ? mem0CloudStore(http, scope, project) : mem0ServerStore(http, scope, project, mem0StoreName(choice.base))
}

async function memoryProject($: any, base: string, config: Config): Promise<string> {
  return config.memory.project !== 'auto' ? config.memory.project : projectId(await gitOutput($, base, ['remote', 'get-url', 'origin']), base)
}

async function memoryPlace($: any, base: string, config: Config): Promise<MemoryPlace> {
  return placeMemory(memoryOptions, {
    openVikingServer: () => openVikingServer($),
    cloudKey: () => $.env.get('MEM0_API_KEY'),
    project: () => memoryProject($, base, config),
  })
}

async function memoryStore($: any, base: string, place: MemoryPlace): Promise<MemoryStore | undefined> {
  const { choice, project } = place
  if (choice.kind === 'openviking') return openVikingStore(mcpCaller($, choice.server), project)
  if (choice.kind === 'mem0') return mem0Store($, base, choice, project)
  return undefined
}

async function memoryReader($: any, base: string, config: Config): Promise<MemoryReader | undefined> {
  try {
    const place = await memoryPlace($, base, config)
    return await openMemoryReader({ config, place, store: () => memoryStore($, base, place), sleep: (ms) => $.clock.sleep(ms) })
  } catch (err) {
    await log($, base, `memory read: failed: ${err instanceof Error ? err.message : String(err)}`)
    return undefined
  }
}

async function hintCloudOnce($: any, base: string, project: string, text: string): Promise<void> {
  const key = CLOUD_HINT_KEY + project
  if (await $.store.get(key)) return
  await $.store.set(key, true)
  $.ui.toast(text, { timeoutMs: cfg.report.toastMs })
  await log($, base, `memory: ${text}`)
}

async function syncToMemory($: any, base: string, mode: SyncMode): Promise<void> {
  try {
    const io = makeIo($, base)
    const config = await loadConfig(io)
    const name = storeNameFor(memoryOptions)
    if (!config.enabled || !config.memory.enabled || !name) return
    if (mode === 'fast' && ((await memoryUpToDate(io, name)) || (await memoryPaused(io, name)))) return
    const place = await memoryPlace($, base, config)
    const block = memorySyncBlock(config, place.choice, place.project)
    if (block) {
      if (mode === 'start' && place.choice.kind === 'mem0' && !place.choice.allowed) await hintCloudOnce($, base, place.project, block)
      return
    }
    const store = await memoryStore($, base, place)
    if (!store) return
    const outcome = await syncMemory({ io, store, project: place.project, mode, now: new Date().toISOString() })
    if (outcome) await log($, base, `memory ${mode} (${place.where}, ${place.project}): ${memoryOutcomeText(outcome)}`)
  } catch (err) {
    await log($, base, `memory ${mode}: failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function syncToMemoryLater($: any, base: string, mode: SyncMode, delayMs = 0): void {
  $.clock.after(delayMs, async () => memoryTurns.sync(mode, (chosen) => syncToMemory($, base, chosen)))
}

const stillSentBy = (project: string, entry: string): string =>
  `${project} goes to cloud memory because of ${entry} in /config (Archivist › Projects sent to cloud memory): change it there.`

async function cloudProjectsCommand($: any, project: string, action: 'on' | 'off'): Promise<string> {
  const row = await optionRow($, /^archivist(@.*)?\.memory_cloud_projects$/)
  if (!row) return 'The plugin options are not available in this session: set them in /config.'
  const entries = readMemoryOptions({ [CLOUD_PROJECTS_OPTION]: row.value }).cloudProjects
  const next = action === 'on' ? withCloudProject(entries, project) : withoutCloudProject(entries, project)
  const sentBy = cloudAllowedBy(project, action === 'on' ? entries : next)
  if (action === 'on' && sentBy) return `${project} already goes to cloud memory (${sentBy} in /config).`
  if (action === 'off' && next.length === entries.length) return sentBy ? stillSentBy(project, sentBy) : `${project} is not sent to cloud memory.`
  const { deny } = await $.config.set({ key: row.key, value: next.join(', ') })
  if (deny) return `Not changed: ${deny}`
  if (action === 'on') return `Added ${project} to the projects sent to cloud memory; its entries go there after the plugin reloads.`
  return sentBy ? stillSentBy(project, sentBy) : `${project} no longer goes to cloud memory. What it sent stays there: /archivist memory clear removes it.`
}

async function memoryCommand($: any, io: Io, config: Config, action: string): Promise<string> {
  try {
    if (action === 'on' || action === 'off') return await cloudProjectsCommand($, await memoryProject($, root, config), action)
    const place = await memoryPlace($, root, config)
    const block = memorySyncBlock(config, place.choice, place.project)
    const at = `${place.where}, project ${place.project}`
    if (action === 'sync') {
      const store = block ? undefined : await memoryStore($, root, place)
      if (!store) return block ?? at
      const outcome = await memoryTurns.byHand(() => syncMemory({ io, store, project: place.project, mode: 'full', now: new Date().toISOString() }))
      return `Synced with ${at}: ${outcome ? memoryOutcomeText(outcome) : 'nothing to do'}.`
    }
    if (action === 'clear') {
      const store = await memoryStore($, root, place)
      if (!store) return block ?? at
      const removed = await memoryTurns.byHand(() => clearMemory(io, store, place.project))
      return [
        `Removed ${removed.length} Archivist items from ${at}.`,
        ...(block ? [] : ['Memory sync is still on, so they come back at the next sync: set memory.enabled to false in .archivist/config.json to keep them out.']),
      ].join(' ')
    }
    const head = place.choice.kind === 'none' ? place.choice.why : `Memory: ${at}`
    return [head, ...(block && block !== head ? [block] : []), ...memoryLines(await loadMemoryCaches(io), storeNameFor(memoryOptions) ?? null)].join('\n')
  } catch (err) {
    return `Memory: ${err instanceof Error ? err.message : String(err)}`
  }
}

async function memoryNote($: any, config: Config): Promise<string | undefined> {
  try {
    const place = await memoryPlace($, root, config)
    if (memoryOptions.memory === 'auto' && place.choice.kind === 'none') return undefined
    return memorySyncBlock(config, place.choice, place.project)
  } catch {
    return undefined
  }
}

/** Runs the pipeline over one finished task. `current` = it belongs to this live session (messages and fork available). */
async function analyse($: any, stored: StoredSegment, current: boolean): Promise<void> {
  const s = stored.seg
  if (analysing) {
    await log($, stored.root, `seg ${s.id}: another analysis is running, retry later`)
    $.clock.after(BUSY_RETRY_MS, async () => analyse($, stored, current))
    return
  }
  analysing = true
  try {
    // A retry or a second schedule may reach a task that has been analysed meanwhile: its key is gone then.
    if (!(await $.store.get(segKey(s)))) {
      await log($, stored.root, `seg ${s.id}: already analysed, skipped`)
      return
    }
    const io = makeIo($, stored.root)
    const config = await loadConfig(io)
    await log($, stored.root, `seg ${s.id}: start (${s.turns.length} turns, ${s.tools.length} tool calls, current=${current})`)
    if (!config.enabled) {
      await $.store.delete(segKey(s))
      await log($, stored.root, `seg ${s.id}: archivist disabled for this project, dropped`)
      return
    }

    const spentKey = BUDGET_KEY + today()
    const spent = ((await $.store.get(spentKey)) as number | undefined) ?? 0
    const usage = await $.session.usage()
    const held = holdOf(spent, (usage.rateLimits ?? []) as RateLimit[], config.analyzer, new Date())
    if (held) {
      await log($, stored.root, `seg ${s.id}: postponed: ${held.reason}`)
      showStatus($, held.status, 'event')
      $.clock.after(RETRY_MS, async () => analyse($, stored, current))
      return
    }

    showStatus($, '📚 analysing the last task…', 'event')
    const result = await analyzeSegment({
      io,
      llm: makeLlm($, config),
      config,
      segment: s,
      ...(current ? { messages: await readMessages($), contextTokens: usage.context?.tokens ?? 0 } : {}),
      memory: await memoryReader($, stored.root, config),
      now: new Date(),
    })
    // The task is done with, whatever came of it: never analyse it twice.
    await $.store.delete(segKey(s))
    await $.store.set(spentKey, spent + weightedTokens(result.usage))
    await log(
      $,
      stored.root,
      result.kind === 'skipped'
        ? `seg ${s.id}: skipped: ${result.reason}`
        : `seg ${s.id}: done: ${result.report.applied.length} applied, ${result.report.proposals.length} proposals, ` +
            `${result.report.rejected.length} dropped, ${weightedTokens(result.usage)} weighted tokens` +
            `${result.report.analysis.error ? `; ${result.report.analysis.error}` : ''} → ${result.reportPath}`,
    )

    if (result.kind === 'skipped') {
      await refreshStatus($, io)
      return
    }
    await $.store.set(LAST_KEY + stored.root, result.reportPath)
    notice = noticeText(result.report)
    showStatus($, statusLine(result.report), 'result')
    $.ui.toast(statusLine(result.report), { timeoutMs: config.report.toastMs })
    syncToMemoryLater($, stored.root, 'fast')
    if (config.report.mode === 'rewake' && current) {
      ownTurnPending = true
      await $.prompt.submit({
        text: `Archivist report (informational; the task is finished, do not resume it). Tell the user in two or three lines what was recorded:\n\n${notice}`,
      })
    }
  } catch (err) {
    const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)
    const kept = (await $.store.get(segKey(s))) as StoredSegment | undefined
    const { failures, drop } = afterFailure(kept?.failures)
    if (drop) await $.store.delete(segKey(s))
    else if (kept) await $.store.set(segKey(s), { ...kept, failures } satisfies StoredSegment)
    await log(
      $,
      stored.root,
      `seg ${s.id}: failed (${failures}/${MAX_FAILURES}${drop ? ', given up' : ', retried at the next session start'}): ${msg}`,
    )
    showStatus($, '📚 analysis failed: /archivist log', 'event')
  } finally {
    analysing = false
  }
}

export function register(on: On, options: PluginOptions): void {
  memoryOptions = readMemoryOptions(options)
  on('session.start', async ($, e, next) => {
    root = await $.session.root()
    session = await $.session.id()
    cfg = await loadConfig(makeIo($, root))
    await $.command.register({
      name: 'archivist',
      description: 'Archivist: what it learned from the last task (report) or the knowledge base status (status)',
      argumentHint: '[report|status|health|stats|recall <words>|review|apply <n>|skip <n>|edit <id> …|deprecate <id> --reason …|memory [status|sync|clear|on|off]|log]',
    })

    // Tasks waiting for analysis: this session's (a module reload dropped their timer; the open one is closed
    // here) get the full analysis, other sessions' (ended before it ran) only their journal.
    const waiting = new Map<string, { stored: StoredSegment; current: boolean }>()
    for (const key of await $.store.keys()) {
      if (!key.startsWith(SEG_KEY)) continue
      const s = (await $.store.get(key)) as StoredSegment | undefined
      if (s?.root !== root) continue
      if (!cfg.enabled) {
        await $.store.delete(key)
        continue
      }
      if (key !== segKey(s.seg)) {
        await $.store.set(segKey(s.seg), s)
        await $.store.delete(key)
      }
      waiting.set(segKey(s.seg), { stored: s, current: s.seg.session === session })
    }
    if (waiting.size) {
      await log($, root, `session.start: ${waiting.size} task(s) waiting for analysis`)
      const config = await loadConfig(makeIo($, root))
      $.clock.after(config.analyzer.idleSeconds * 1000, async () => {
        for (const w of waiting.values()) await analyse($, w.stored, w.current)
      })
    }
    await refreshStatus($, makeIo($, root))
    syncToMemoryLater($, root, 'start', MEMORY_CHECK_AFTER_START_MS)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.attach', async ($, e, next) => {
    const r = await next(e)
    // Recount: the queue may have changed outside the mod (a triage through the CLI) while no app was attached.
    if (root && shouldRecount(statusKind)) await refreshStatus($, makeIo($, root))
    else if (lastStatus) $.ui.status(lastStatus)
    return r
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    if (ownTurnPending) {
      ownTurnPending = false
      ownTurns.add(e.turnId)
      return next(e)
    }
    idle?.cancel()
    idle = undefined
    cfg = await loadConfig(makeIo($, root))
    if (!cfg.enabled) {
      await dropSegment($)
      return next(e)
    }
    seg ??= newSegment()
    seg.prompts.push(e.text)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('classic.PostToolUse', async ($, e, next) => {
    if (seg) {
      const ev: ToolEvent = { tool: e.tool_name, ok: true }
      const target = toolTarget(root, e.tool_name, e.tool_input, cfg.privacy.excludePaths)
      if (target) ev.target = target
      if (e.duration_ms !== undefined) ev.durationMs = e.duration_ms
      if (e.agent_id) ev.agent = e.agent_id
      seg.tools.push(ev)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('classic.PostToolUseFailure', async ($, e, next) => {
    if (seg && !e.is_interrupt) {
      const ev: ToolEvent = { tool: e.tool_name, ok: false, error: mentionsExcluded(e.error, cfg.privacy.excludePaths, root) ? undefined : truncate(redact(e.error.replace(/\s+/g, ' ')).text, 300) }
      const target = toolTarget(root, e.tool_name, e.tool_input, cfg.privacy.excludePaths)
      if (target) ev.target = target
      if (e.agent_id) ev.agent = e.agent_id
      seg.tools.push(ev)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('classic.InstructionsLoaded', async ($, e, next) => {
    if (seg && e.file_path.includes(PATHS.rulesDir)) {
      const r: { file: string; trigger?: string } = { file: relPath(root, e.file_path) }
      if (e.trigger_file_path) r.trigger = relPath(root, e.trigger_file_path)
      seg.rulesLoaded.push(r)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined || ownTurns.has(e.turnId)) return r
    if (seg) {
      const config = (cfg = await loadConfig(makeIo($, root)))
      if (!config.enabled) await dropSegment($)
      else {
        seg.turns.push({ turnId: e.turnId, durationMs: e.durationMs, usage: addUsage(emptyUsage(), toUsage(e.usage)) })
        if (e.answer) seg.answers.push(truncate(redact(e.answer).text, 2000))
        await saveSegment($)
        idle?.cancel()
        idle = $.clock.after(config.analyzer.idleSeconds * 1000, async () => {
          idle = undefined
          const s = seg
          if (!s) return
          seg = undefined
          await analyse($, { root, seg: s }, true)
        })
      }
    }
    // The turn may have changed entries or the queue through the CLI (archivist apply/skip/edit, the triage skill):
    // recount. An event (analysing, postponed, failed) stays until the next analysis replaces it.
    if (root && shouldRecount(statusKind)) await refreshStatus($, makeIo($, root))
    else if (lastStatus) $.ui.status(lastStatus)
    if (root) syncToMemoryLater($, root, 'fast')
    if (!notice) return r
    // r.text is the answer itself: replace it with the notice, never append to it, or the answer is shown twice.
    const text = notice
    notice = undefined
    return { ...r, text }
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'archivist' }, async ($, e) => {
    const io = makeIo($, root)
    const [verb = 'report', ...rest] = splitArgs(e.args)
    if (verb === 'log') {
      const lines = ((await $.store.get(logKey(root))) as string[] | undefined) ?? []
      return { text: lines.length ? [`Archivist log for ${root}:`, ...lines.slice(-30)].join('\n') : `Archivist log for ${root} is empty.` }
    }
    if (verb === 'review') return { text: reviewText(await listProposals(io)) }
    if (verb === 'edit' || verb === 'deprecate') {
      const { words, opts } = parseOptions(rest)
      const id = words[0]
      if (!id) return { text: `Usage: /archivist ${verb === 'edit' ? 'edit <id> [--title "…"] [--content "…"] [--why "…"] [--paths "a/**,b/**"]' : 'deprecate <id> --reason "…"'}` }
      const now = new Date().toISOString()
      const r =
        verb === 'deprecate'
          ? await deprecateEntry(io, cfg, id, opts.reason ?? '', now)
          : await editEntry(io, cfg, id, editFromOptions(opts), now)
      await refreshStatus($, io)
      syncToMemoryLater($, root, 'fast')
      return { text: r.ok ? `${verb === 'edit' ? 'Updated' : 'Retired'} \`${r.entry.id}\`: ${r.entry.title}` : `Not changed: ${r.reason}` }
    }
    if (verb === 'memory') return { text: await memoryCommand($, io, cfg, rest[0] ?? 'status') }
    if (verb === 'stats') return { text: await statsText(io, (await loadState(io)).entries) }
    if (verb === 'health')
      return {
        text: await healthText(io, (await loadState(io)).entries, cfg, new Date(), {
          log: ((await $.store.get(logKey(root))) as string[] | undefined) ?? [],
          spentToday: ((await $.store.get(BUDGET_KEY + today())) as number | undefined) ?? 0,
          memoryNote: await memoryNote($, cfg),
          memoryInUse: storeNameFor(memoryOptions) ?? null,
        }),
      }
    if (verb === 'recall') {
      const { entries } = await loadState(io)
      const query = rest.join(' ')
      const memory = await memoryReader($, root, await loadConfig(io))
      return { text: await recallAcross({ journal: recallText(entries, query), memory, query, known: new Set(entries.keys()) }) }
    }
    if (verb === 'apply' || verb === 'skip') {
      const chosen = pick(await listProposals(io), rest.join(','))
      if (!chosen.length) return { text: `Usage: /archivist ${verb} <n|1,3|all> — numbers from /archivist review.` }
      const now = new Date().toISOString()
      if (verb === 'skip') {
        await skipProposals(io, chosen, now)
        await refreshStatus($, io)
        return { text: `Skipped: ${chosen.map((p) => describeOp(p.op)).join('; ')}. The same ideas will not be proposed again.` }
      }
      const outcomes = await applyProposals(io, cfg, chosen, now)
      await refreshStatus($, io)
      syncToMemoryLater($, root, 'fast')
      return { text: ['Recorded:', ...outcomes.map((o) => `- ${o.title ?? ''}${o.id ? ` \`${o.id}\`` : ''}${o.reason ? ` (${o.reason})` : ''}`)].join('\n') }
    }
    if (verb === 'status') {
      const state = await loadState(io)
      const active = activeEntries(state.entries)
      const by = (t: string) => active.filter((x) => x.type === t).length
      const queued = (await listProposals(io)).length
      const open = seg ? `open task: ${seg.turns.length} turns, ${seg.tools.length} tool calls` : 'no open task'
      return {
        text: [
          `Archivist: ${active.length} active entries (${by('command')} commands, ${by('gotcha')} gotchas, ${by('decision')} decisions)`,
          `${queued} proposals waiting for review: /archivist review`,
          open,
          state.badLines.length ? `ledger: ${state.badLines.length} unreadable lines` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      }
    }
    const path = (await $.store.get(LAST_KEY + root)) as string | undefined
    const text = path ? await io.read(path) : undefined
    return { text: text ?? 'Archivist has no report yet: it writes one after a task that taught something.' }
  })
}

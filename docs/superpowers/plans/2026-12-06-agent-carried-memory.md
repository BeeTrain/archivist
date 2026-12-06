# Память переносит агент: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Archivist перестаёт подключаться к системам памяти сам: записи сохраняет агент своей памятью на любой из четырёх платформ, а Archivist ведёт учёт и выдаёт работу через CLI и навык `memory`.

**Architecture:** `src/core/memory.ts` становится чистым учётом: состояние по платформам в `.archivist/.local/agent-memory.json`, списки «сохранить» и «убрать», метки, переходы согласия. Команда `archivist memory` в CLI отдаёт и принимает работу, четыре адаптера добавляют одну строку на старте сессии, навык `memory` в каждом пакете описывает агенту шаги. Прямой код (mem0, OpenViking, опции `/config`, чтение памяти куратором) удаляется первым заданием.

**Tech Stack:** TypeScript, Node ≥ 20, vitest, esbuild (`scripts/build.mjs`), собранные пакеты в git.

**Spec:** `docs/superpowers/specs/2026-12-06-agent-carried-memory-design.md`

## Global Constraints

- Ветка `feature/agent-memory` от `9d1fffa` (Archivist 1.9.4). Версию и `CHANGELOG.md` не трогать: их выбирает автор.
- Комментариев в новом и изменённом коде нет. Существующие комментарии в нетронутых строках остаются.
- Собранные пакеты лежат в git, CI сравнивает их с исходниками. Каждое задание, которое меняет `src/`, заканчивается `npm run build` и коммитит `plugin/`, `plugin-codex/`, `plugin-opencode/`, `plugin-antigravity/`.
- В рабочей копии есть `.claude/worktrees/`, и vitest подбирает тесты оттуда. Тесты запускать так: `npx vitest run --exclude '.claude/**'`. Полная проверка: `npm run typecheck && npx vitest run --exclude '.claude/**' && npm run build`.
- После каждого задания проходят `npm run validate:codex`, `npm run validate:opencode`, `npm run validate:antigravity`.
- Коммиты: сообщения на английском, без `Co-Authored-By`, без «Generated with» и без любых упоминаний ассистента. Пуша нет: его делает пользователь отдельной просьбой.
- Тестовые токены, похожие на ключи вендоров, собираются во время выполнения (`["sk", "ant", "…"].join("-")`).
- Значения из дизайна: порция 20; ключ элемента `archivist/<проект>/<id>`; подпись `Project: <проект> · Archivist <id> · updated <время>`; метки `<id>@<updated>` и `<id>@removed`; платформы `claude`, `codex`, `opencode`, `antigravity`; `memory.enabled` по умолчанию `true`.
- Навыки пишутся на английском. Документация меняется на ru, en и zh-CN в одном задании; русский текст первичен.
- До согласия «да» текст записей агенту не выдаётся ни одной командой.

## Review Focus

Условия, которые дизайн подразумевает, но его список тестов не называет. Тест на каждое добавлен в указанное задание.

1. **Файл состояния испорчен или правлен руками** (не JSON, нет полей). Ожидание: читается как «не спрошено», команды не падают, следующая запись пишет исправный файл. Задание 2.
2. **Две платформы в одном проекте.** Запись состояния для `codex` не меняет и не теряет блок `claude`. Задание 2.
3. **Имя памяти отличается регистром или пробелами** («OpenViking», « openviking »). Ожидание: та же память, список отправленного сохраняется. Задание 2.
4. **Читающие команды ничего не пишут.** `memory status` и `memory pending` в проекте без `.archivist/` и с пустым журналом отвечают и не создают файлов. Задание 3.
5. **Чужие, повторные и запоздалые метки.** Неизвестный id, строка без `@`, метка сохранения до согласия, одна метка дважды, `allow` посреди очистки. Ожидание: каждая метка судится отдельно, принятые не откатываются, повтор ничего не ломает, `allow` останавливает очистку и оставляет остаток в учёте. Задание 2.

---

### Перед заданием 1: документы в ветке

- [ ] Закоммитить дизайн и план:

```bash
git add docs/superpowers/specs/2026-12-06-agent-carried-memory-design.md docs/superpowers/plans/2026-12-06-agent-carried-memory.md
git commit -m "Add design and plan for agent-carried memory"
```

---

### Task 1: Удалить прямое подключение к памяти

**Files:**
- Delete: `src/core/memory-choice.ts`, `src/core/memory-lane.ts`, `src/core/memory-mem0.ts`, `src/core/memory-openviking.ts`, `src/core/memory-search.ts`, `src/core/mem0-scope.ts`
- Delete: `test/memory-choice.test.ts`, `test/memory-grounding.test.ts`, `test/memory-lane.test.ts`, `test/memory-mem0.test.ts`, `test/memory-openviking.test.ts`, `test/memory-search.test.ts`, `test/memory-settings.test.ts`, `test/mem0-scope.test.ts`
- Modify: `src/core/memory.ts`, `test/memory.test.ts`, `test/helpers.ts`, `test/analyzer.test.ts`
- Modify: `src/adapters/claude/mod/register.ts`, `src/analyzer/pipeline.ts`, `src/analyzer/prompts.ts`, `src/analyzer/report.ts`, `src/core/validate.ts`, `src/core/maintenance.ts`, `src/cli/main.ts`, `plugin/.claude-plugin/plugin.json`

**Interfaces:**
- Consumes: ничего.
- Produces: `src/core/memory.ts` экспортирует только `projectId(remote: string | undefined, root: string): string` и `renderItem(e: Entry, project: string): string` с прежним поведением. `analyzeSegment` больше не принимает `memory`. `validateOps` больше не принимает `groundedIn`. `HealthExtras` — только `log` и `spentToday`. `register(on: On): void`.

- [ ] **Step 1: Сократить `src/core/memory.ts`**

Оставить `segment`, `localProject`, `hostAndPath`, `projectId`, `TYPE_LABEL`, `signatureLine`, `renderItem` и нужные им импорты. Всё остальное (классы ошибок, `MemoryStore`, `MemoryCache`, `reconcile`, `syncMemory`, `clearMemory`, `readSignature`, кэши) удалить.

- [ ] **Step 2: Сократить тесты и помощники**

`test/memory.test.ts`: оставить `describe("projectId")` и из `describe("an item in memory")` два теста про текст элемента; тест про `readSignature` и всё ниже удалить. `test/helpers.ts`: удалить `fakeMemoryStore` и импорт из `memory.js`. `test/analyzer.test.ts`: удалить `describe("reading memory for the curator")` целиком и импорты `MemoryHit`, `MemoryReader`.

- [ ] **Step 3: Убрать чтение памяти из анализатора**

- `src/analyzer/pipeline.ts`: импорт `factsForTask`, поле `memory?: MemoryReader`, переменная `remembered`, часть `note` про факты из памяти, аргументы `memoryFacts` и `groundedIn`, поле `memory` в `analysis`.
- `src/analyzer/prompts.ts`: импорт, правило про «REFERENCE DATA FROM THE USER'S MEMORY» в системном промпте, `memorySection`, параметр `memoryFacts`.
- `src/analyzer/report.ts`: импорт, поле `memory?: MemoryFact[]`, раздел «Shown from memory».
- `src/core/validate.ts`: `IN_THE_NOTES`, `NOT_IN_NOTES`, `RETIREMENT_REVIEW`, `supportedBy`, параметр `groundedIn`, `grounding`, `memoryWasShown`, `groundless` и три ветки, которые от них зависят (отправка на ревью неподтверждённого добавления, правки и любого вывода из правил при показанной памяти). `codeSpans` остаётся: его используют `sameChange` и проверка команд.

- [ ] **Step 4: Убрать память из мода Claude Code**

В `src/adapters/claude/mod/register.ts` удалить: импорты из `memory*.js` и `mem0-scope.js`, `memoryLines` из импорта `maintenance.js`, `CLOUD_HINT_KEY`, `MEMORY_CHECK_AFTER_START_MS`, `memoryOptions`, `memoryTurns`, функции `mcpCaller`, `openVikingServer`, `gitOutput`, `optionRow`, `mem0UserIds`, `mem0Fetcher`, `mem0Store`, `memoryProject`, `memoryPlace`, `memoryStore`, `memoryReader`, `hintCloudOnce`, `syncToMemory`, `syncToMemoryLater`, `stillSentBy`, `cloudProjectsCommand`, `memoryCommand`, `memoryNote`; все вызовы `syncToMemoryLater`; аргумент `memory` в `analyzeSegment`; ветку `verb === 'memory'`; `memoryNote` и `memoryInUse` в вызове `healthText`. Ветка `recall` возвращает `{ text: recallText(entries, rest.join(' ')) }`. Из `argumentHint` убрать `|memory [status|sync|clear|on|off]`. Сигнатура: `export function register(on: On): void`, импорт `PluginOptions` убрать.

- [ ] **Step 5: Убрать память из health, uninstall и манифеста**

- `src/core/maintenance.ts`: импорт из `memory.js`, поля `memoryNote` и `memoryInUse`, `inUse`, `memoryInUseLines`, `memoryLines`, раздел `## Memory`, два пункта «What to do» про `/archivist memory sync` и про выключенные файлы правил без памяти.
- `src/cli/main.ts`: импорт `loadMemoryCaches`, переменная `inMemory` и цикл с подсказкой про `/archivist memory clear`.
- `plugin/.claude-plugin/plugin.json`: блок `userConfig` целиком.

- [ ] **Step 6: Проверить**

Run: `npm run typecheck && npx vitest run --exclude '.claude/**' && npm run build`
Expected: без ошибок.

Run: `grep -rniE "mem0|openviking|memory-(choice|lane|search)|groundedIn|factsForTask|userConfig" src test scripts plugin/.claude-plugin plugin/hooks plugin/bin plugin-codex/bin plugin-opencode/index.js plugin-opencode/bin plugin-antigravity/bin`
Expected: пусто.

Run: `npm run validate:codex && npm run validate:opencode && npm run validate:antigravity`
Expected: три строки «verified».

- [ ] **Step 7: Commit**

```bash
git add -A src test plugin plugin-codex plugin-opencode plugin-antigravity
git commit -m "Remove the direct memory connection"
```

---

### Task 2: Учёт в `src/core/memory.ts`

**Files:**
- Modify: `src/core/memory.ts`
- Test: `test/memory.test.ts`

**Interfaces:**
- Consumes: `projectId`, `renderItem` (задание 1); `Io`, `Target` из `core/io.ts`; `loadState` из `core/ledger.ts`; `findStale` из `core/render.ts`; `withLock` из `core/lock.ts`; `loadConfig`, `Config` из `core/config.ts`.
- Produces:

```ts
export type Consent = "unasked" | "yes" | "no" | "none";
export interface PlatformMemory {
  consent: Consent;
  memory?: string;
  sent: Record<string, string>;
  deferred: Record<string, string>;
  clearing?: boolean;
}
export const MEMORY_STATE = ".archivist/.local/agent-memory.json";
export const PORTION = 20;
export const REMOVED = "removed";
export type MemorySeed = () => Promise<string | undefined>;

export const freshMemory: () => PlatformMemory;
export const loadMemoryPlatforms: (io: Io, seed?: MemorySeed) => Promise<Partial<Record<Target, PlatformMemory>>>;
export const loadMemoryState: (io: Io, seed?: MemorySeed) => Promise<PlatformMemory>;
export const updateMemoryState: (io: Io, change: (state: PlatformMemory) => PlatformMemory, seed?: MemorySeed) => Promise<PlatformMemory>;

export const memoryKey: (project: string, id: string) => string;
export interface SaveItem { mark: string; key: string; title: string; text: string }
export interface RemoveItem { mark: string; key: string; title: string }
export interface Pending {
  consent: Consent; memory?: string; clearing: boolean;
  save: SaveItem[]; remove: RemoveItem[];
  waiting: number; more: number; deferred: number;
}
export const memoryCounts: (entries: Map<string, Entry>, stale: Set<string>, state: PlatformMemory) => { inMemory: number; save: number; remove: number; deferred: number };
export const pendingOf: (args: { entries: Map<string, Entry>; stale: Set<string>; state: PlatformMemory; project: string; retry?: boolean; limit?: number }) => Pending;

export const allowMemory: (state: PlatformMemory, memory: string) => PlatformMemory;
export const denyMemory: (state: PlatformMemory) => PlatformMemory;
export const noMemory: (state: PlatformMemory) => PlatformMemory;
export const startClear: (state: PlatformMemory) => PlatformMemory;
export const settleMarks: (args: { state: PlatformMemory; entries: Map<string, Entry>; marks: string[]; verb: "done" | "skip" }) => { state: PlatformMemory; accepted: string[]; rejected: { mark: string; reason: string }[] };

export const memoryOff: (config: Config) => string | undefined;
export const reminderLine: (consent: Consent, waiting: number, at: "command" | "start") => string | undefined;
export const memoryWaiting: (io: Io, seed?: MemorySeed) => Promise<{ consent: Consent; waiting: number }>;
export const memoryReminder: (io: Io, at: "command" | "start", seed?: MemorySeed) => Promise<string | undefined>;
export const memoryStatusText: (args: { io: Io; project: string; seed?: MemorySeed }) => Promise<string>;
```

Правила, которые сигнатуры не определяют:

- **Файл.** `{ "v": 1, "platforms": { "<платформа>": PlatformMemory } }`. Платформа — `io.target ?? "claude"`. Файла нет, он не разбирается или блок платформы неполный — недостающее берётся из `freshMemory()` (`consent: "unasked"`, пустые `sent` и `deferred`). `seed` вызывается, только когда локального файла нет; его текст разбирается как локальный файл. Чтение ничего не пишет. `updateMemoryState` под `withLock` читает файл заново, меняет блок своей платформы, остальные блоки пишет как были.
- **Счёт.** «Сохранить»: запись действует, её нет в `stale`, `sent[id] !== updated` и `deferred[id] !== updated`. «Убрать»: id есть в `sent`, запись есть в журнале, она не действует, `deferred[id] !== "removed"`. При `clearing` «убрать» — все id из `sent`, «сохранить» пусто. `retry: true` — `deferred` не учитывается. `inMemory` — число ключей `sent`.
- **Выдача.** `waiting` — сумма двух счётов при любом согласии. Списки непусты только при `consent === "yes"`, а при `clearing` — только `remove`. Порядок: сначала «убрать» по `id`, потом «сохранить» по `updated`, затем по `id`; обрезка по `limit ?? PORTION`. `more = waiting − save.length − remove.length`. Заголовок удаляемой записи, которой нет в журнале (возможно только при очистке), — её id.
- **Метки.** Метка делится по первому `@`. `done <id>@<updated>` и `skip <id>@<updated>` принимаются, если согласие «да», запись действует и её `updated` равен метке; `done` пишет `sent[id]` и снимает `deferred[id]`, `skip` пишет `deferred[id]`. `done <id>@removed` и `skip <id>@removed` принимаются, если id есть в `sent` и запись не действует либо идёт очистка; `done` снимает `sent[id]` и `deferred[id]`; `skip` при очистке снимает `sent[id]`, иначе пишет `deferred[id] = "removed"`. Когда при очистке `sent` опустел, `clearing` снимается. Причины отказа: `not a mark from archivist memory pending`, `memory is not allowed here`, `changed since it was handed out`, `not waiting for removal`.
- **Согласие.** `allowMemory`: имя обрезается по краям; если прежнее имя есть и отличается без учёта регистра, `sent` и `deferred` очищаются; итог `consent: "yes"`, новое имя, `clearing` снят. `denyMemory` и `noMemory` меняют только `consent`. `startClear`: `consent: "no"`, `deferred` пуст, `clearing` равен «`sent` непуст».
- **Выключатели.** `memoryOff`: при `enabled: false` — `Archivist is disabled for this project (enabled: false in .archivist/config.json)`; при `memory.enabled: false` — `memory carry-over is off for this project (memory.enabled: false in .archivist/config.json)`.
- **Строка.** `reminderLine` возвращает `undefined`, если `waiting === 0`, согласие «нет» или «памяти нет», либо `at === "start"` при согласии не «да». Иначе: `Archivist memory: 3 entries are waiting. Run the Archivist memory skill to carry them to the memory connected to this agent.` (для одной: `1 entry is waiting` и `carry it`). `memoryWaiting` при выключателе возвращает `waiting: 0`; при согласии «нет» и «памяти нет» журнал не читает.
- **Статус.** Строки `memoryStatusText`, по порядку:
  1. `Memory carry-over: on` или `Memory carry-over: off (<причина>)`
  2. `Platform: <платформа> · keys archivist/<проект>/<id>`
  3. `Consent: not asked` | `Consent: yes, memory "<имя>"` | `Consent: no` | `Consent: no memory connected`
  4. `In memory: N · waiting: N · to remove: N · deferred: N`
  5. при очистке: `Clearing: N left to remove. Run the Archivist memory skill with clear to continue.`
  6. при «нет» или «памяти нет», непустом `sent` и без очистки: `N entries stay in "<имя>": the Archivist memory skill with clear removes them.`
  7. при `deferred > 0`: `Deferred entries come back with: archivist memory pending --retry`
  8. если в `.archivist/.local/` есть файлы `memory-<хранилище>.json`: `Archivist 1.9.4 and earlier wrote entries to <хранилища через запятую> directly: they may still be there, and this version does not track them.`

- [ ] **Step 1: Написать падающие тесты**

Добавить в `test/memory.test.ts`. Общие заготовки:

```ts
const project = "github.com/beetrain/archivist";
const ts = "2026-10-23T10:00:00.000Z";
const later = "2026-10-23T12:00:00.000Z";
const gotcha = entry({ id: "gk-1", type: "gotcha", title: "Mod code has no Node types", content: "Typecheck it with `tsc -p tsconfig.mod.json`", created: ts, updated: ts });
const command = entry({ id: "cmd-1", type: "command", title: "Full check", content: "`npm run check`", created: ts, updated: ts });
const retired: Entry = { ...gotcha, status: "deprecated" };
const ledger = (...entries: Entry[]) => new Map(entries.map((e) => [e.id, e]));
const yes = (over: Partial<PlatformMemory> = {}): PlatformMemory => ({ ...freshMemory(), consent: "yes", memory: "openviking", ...over });
const lists = (entries: Map<string, Entry>, state: PlatformMemory, extra: { stale?: Set<string>; retry?: boolean } = {}) =>
  pendingOf({ entries, stale: extra.stale ?? new Set(), state, project, retry: extra.retry });
```

`describe("what waits for memory")`:

```ts
it("hands out a count and no text before consent", () => {
  expect(lists(ledger(gotcha, command), freshMemory())).toMatchObject({ consent: "unasked", save: [], remove: [], waiting: 2, more: 2 });
});
it("hands out an entry with its mark, key and text once allowed", () => {
  expect(lists(ledger(gotcha), yes()).save).toEqual([{ mark: `gk-1@${ts}`, key: `archivist/${project}/gk-1`, title: gotcha.title, text: renderItem(gotcha, project) }]);
});
it("leaves out what was sent and brings back what changed since", () => {
  expect(lists(ledger(gotcha), yes({ sent: { "gk-1": ts } })).waiting).toBe(0);
  expect(lists(ledger({ ...gotcha, updated: later }), yes({ sent: { "gk-1": ts } })).save[0]!.mark).toBe(`gk-1@${later}`);
});
it("asks to remove what the ledger retired, by key and title only", () => {
  expect(lists(ledger(retired), yes({ sent: { "gk-1": ts } })).remove).toEqual([{ mark: "gk-1@removed", key: `archivist/${project}/gk-1`, title: gotcha.title }]);
});
it("leaves alone a sent entry this ledger does not know", () => {
  expect(lists(ledger(command), yes({ sent: { "other-1": ts, "cmd-1": ts } }))).toMatchObject({ remove: [], waiting: 0 });
});
it("skips an entry whose evidence is gone", () => {
  expect(lists(ledger(gotcha, command), yes(), { stale: new Set(["gk-1"]) }).save.map((s) => s.mark)).toEqual([`cmd-1@${ts}`]);
});
it("cuts a batch at twenty, removals first", () => {
  const many = Array.from({ length: 25 }, (_, i) => entry({ id: `cmd-${i}`, type: "command", title: `C${i}`, content: "`x`", created: ts, updated: ts }));
  const r = lists(ledger(retired, ...many), yes({ sent: { "gk-1": ts } }));
  expect([r.remove.length, r.save.length, r.waiting, r.more]).toEqual([1, 19, 26, 6]);
});
it("keeps a deferred entry out until it changes or a retry asks", () => {
  const state = yes({ deferred: { "gk-1": ts } });
  expect(lists(ledger(gotcha), state)).toMatchObject({ save: [], waiting: 0, deferred: 1 });
  expect(lists(ledger(gotcha), state, { retry: true }).save).toHaveLength(1);
  expect(lists(ledger({ ...gotcha, updated: later }), state).save).toHaveLength(1);
});
```

`describe("marks")`:

```ts
const settle = (state: PlatformMemory, entries: Map<string, Entry>, verb: "done" | "skip", ...marks: string[]) => settleMarks({ state, entries, marks, verb });

it("records a save and a removal that were done", () => {
  const r = settle(yes({ sent: { "gk-1": ts } }), ledger(retired, command), "done", "gk-1@removed", `cmd-1@${ts}`);
  expect(r.state.sent).toEqual({ "cmd-1": ts });
  expect(r.rejected).toEqual([]);
});
it("rejects a save mark for a version that changed since", () => {
  const r = settle(yes(), ledger({ ...gotcha, updated: later }), "done", `gk-1@${ts}`);
  expect(r).toMatchObject({ accepted: [], rejected: [{ mark: `gk-1@${ts}`, reason: "changed since it was handed out" }] });
  expect(r.state.sent).toEqual({});
});
it("defers what the memory tool cannot do", () => {
  const r = settle(yes({ sent: { "gk-1": ts } }), ledger(retired, command), "skip", "gk-1@removed", `cmd-1@${ts}`);
  expect(r.state).toMatchObject({ sent: { "gk-1": ts }, deferred: { "gk-1": "removed", "cmd-1": ts } });
});
it("judges every mark on its own", () => {
  const r = settle(yes(), ledger(gotcha), "done", "nonsense", "ghost-9@removed", `gk-1@${ts}`, `gk-1@${ts}`);
  expect(r.accepted).toEqual([`gk-1@${ts}`, `gk-1@${ts}`]);
  expect(r.rejected.map((x) => x.reason)).toEqual(["not a mark from archivist memory pending", "not waiting for removal"]);
  expect(r.state.sent).toEqual({ "gk-1": ts });
});
it("takes no save mark before consent", () => {
  expect(settle(freshMemory(), ledger(gotcha), "done", `gk-1@${ts}`).rejected[0]!.reason).toBe("memory is not allowed here");
});
```

`describe("consent")`:

```ts
it("treats a name that differs only by case or spaces as the same memory", () => {
  expect(allowMemory(yes({ sent: { "gk-1": ts } }), " OpenViking ")).toMatchObject({ consent: "yes", memory: "OpenViking", sent: { "gk-1": ts } });
});
it("forgets what it sent when the memory changes", () => {
  expect(allowMemory(yes({ sent: { "gk-1": ts }, deferred: { "cmd-1": ts } }), "mem0")).toMatchObject({ memory: "mem0", sent: {}, deferred: {} });
});
it("keeps what was sent after a no or a none", () => {
  expect(denyMemory(yes({ sent: { "gk-1": ts } }))).toMatchObject({ consent: "no", sent: { "gk-1": ts } });
  expect(noMemory(yes({ sent: { "gk-1": ts } }))).toMatchObject({ consent: "none", sent: { "gk-1": ts } });
});
it("clears in batches, without text, until nothing is left", () => {
  const clearing = startClear(yes({ sent: { "gk-1": ts, "cmd-1": ts }, deferred: { "gk-1": "removed" } }));
  expect(clearing).toMatchObject({ consent: "no", clearing: true, deferred: {} });
  const batch = lists(ledger(gotcha, command), clearing);
  expect(batch.save).toEqual([]);
  expect(batch.remove.map((r) => r.mark)).toEqual(["cmd-1@removed", "gk-1@removed"]);
  const done = settle(clearing, ledger(gotcha, command), "done", "cmd-1@removed");
  const skipped = settle(done.state, ledger(gotcha, command), "skip", "gk-1@removed");
  expect(skipped.state).toMatchObject({ sent: {}, clearing: false });
});
it("stops a clear when the memory is allowed again, and keeps the rest tracked", () => {
  const state = allowMemory(startClear(yes({ sent: { "gk-1": ts } })), "openviking");
  expect(state).toMatchObject({ consent: "yes", clearing: false, sent: { "gk-1": ts } });
});
it("has nothing to clear when nothing was sent", () => {
  expect(startClear(yes())).toMatchObject({ consent: "no", clearing: false });
});
```

`describe("the state file")`:

```ts
it("keeps each platform's block apart", async () => {
  const io = memoryIo();
  await updateMemoryState({ ...io, target: "codex" }, (s) => allowMemory(s, "openviking"));
  await updateMemoryState({ ...io, target: "claude" }, noMemory);
  expect((await loadMemoryState({ ...io, target: "codex" })).consent).toBe("yes");
  expect(Object.keys(await loadMemoryPlatforms(io)).sort()).toEqual(["claude", "codex"]);
});
it.each(["not json", "{}", '{"v":1,"platforms":{"claude":{"consent":"yes"}}}'])("reads %s without failing", async (text) => {
  const state = await loadMemoryState(memoryIo({ [MEMORY_STATE]: text }));
  expect(state).toMatchObject({ sent: {}, deferred: {} });
});
it("takes the main checkout's state when this copy has none, and writes nothing while reading", async () => {
  const io = memoryIo();
  const seed = async () => JSON.stringify({ v: 1, platforms: { claude: yes({ sent: { "gk-1": ts } }) } });
  expect(await loadMemoryState(io, seed)).toMatchObject({ consent: "yes", sent: { "gk-1": ts } });
  expect(io.files.size).toBe(0);
  await updateMemoryState(io, denyMemory, seed);
  expect(await loadMemoryState(io, async () => undefined)).toMatchObject({ consent: "no", sent: { "gk-1": ts } });
});
```

`describe("the reminder")`:

```ts
it.each([
  ["yes", 3, "command", "Archivist memory: 3 entries are waiting. Run the Archivist memory skill to carry them to the memory connected to this agent."],
  ["unasked", 1, "command", "Archivist memory: 1 entry is waiting. Run the Archivist memory skill to carry it to the memory connected to this agent."],
  ["unasked", 3, "start", undefined],
  ["no", 3, "command", undefined],
  ["none", 3, "command", undefined],
  ["yes", 0, "start", undefined],
] as const)("%s, %i waiting, at %s", (consent, waiting, at, line) => {
  expect(reminderLine(consent, waiting, at)).toBe(line);
});
it("says nothing when the project switched carry-over off", async () => {
  const io = memoryIo({ ".archivist/config.json": '{"memory":{"enabled":false}}' });
  await appendLedger(io, [{ v: 1, ts, op: "add", entry: gotcha }]);
  expect(await memoryReminder(io, "command")).toBeUndefined();
});
it("counts what waits for the platform that asks", async () => {
  const io = memoryIo();
  await appendLedger(io, [{ v: 1, ts, op: "add", entry: gotcha }]);
  expect(await memoryReminder(io, "command")).toContain("1 entry is waiting");
  await updateMemoryState(io, noMemory);
  expect(await memoryReminder(io, "command")).toBeUndefined();
});
```

`describe("status")`: один тест — после `allowMemory`, одной отправленной записи и файла `.archivist/.local/memory-openviking.json` текст содержит строки `Memory carry-over: on`, `Consent: yes, memory "openviking"`, `In memory: 1 · waiting: 1 · to remove: 0 · deferred: 0` и строку про `openviking` из пункта 8. Второй тест — после `denyMemory` с непустым `sent` текст содержит `1 entries stay in "openviking"`.


- [ ] **Step 2: Убедиться, что тесты падают**

Run: `npx vitest run --exclude '.claude/**' test/memory.test.ts`
Expected: FAIL, импортируемых имён нет в `src/core/memory.ts`.

- [ ] **Step 3: Реализовать учёт в `src/core/memory.ts`**

По сигнатурам и правилам из блока Interfaces. Все функции переходов и `pendingOf` чистые: возвращают новое состояние, входное не меняют.

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `npx vitest run --exclude '.claude/**' test/memory.test.ts`
Expected: PASS.

Run: `npm run typecheck`
Expected: без ошибок.

- [ ] **Step 5: Commit**

```bash
git add src/core/memory.ts test/memory.test.ts
git commit -m "Keep the books on what the agent carried to memory"
```

---

### Task 3: Команда `archivist memory` и строка-напоминание

**Files:**
- Create: `src/cli/memory.ts`
- Modify: `src/cli/main.ts`, `src/cli/node-io.ts`, `src/core/maintenance.ts`, `src/adapters/opencode/commands.ts`, `src/adapters/opencode/index.ts`
- Test: `test/memory-cli.test.ts`; дополнить `test/health.test.ts`, `test/opencode.test.ts`, `test/antigravity.test.ts`

**Interfaces:**
- Consumes: всё из блока Produces задания 2.
- Produces:

```ts
// src/cli/memory.ts
export interface MemoryDeps { project: () => Promise<string>; seed?: MemorySeed }
export const memoryCommand: (io: Io, args: string[], deps: MemoryDeps) => Promise<{ text: string; code: number }>;

// src/cli/node-io.ts
export const originRemote: (root: string) => string | undefined;
export const memorySeed: (root: string) => MemorySeed;
```

- `originRemote`: `git -C <root> remote get-url origin`, при ошибке `undefined`.
- `memorySeed`: `git -C <root> rev-parse --path-format=absolute --git-common-dir`; основная копия — родитель этого каталога. Если git не ответил или основная копия и есть `root`, возвращает `undefined`; иначе текст её `.archivist/.local/agent-memory.json` или `undefined`.

Подкоманды `memoryCommand` (первое слово `args`; без слова — `status`):

| Подкоманда | Действие | Вывод и код |
|---|---|---|
| `status` | `memoryStatusText` | текст, 0 |
| `pending [--json] [--retry]` | `pendingOf`; ничего не пишет | см. ниже, 0 |
| `done <метка…>`, `skip <метка…>` | `settleMarks` через `updateMemoryState` | `done: N` или `skipped: N`, затем по строке `  · <метка>: <причина>` на отказ. Код 2 без меток, 1 если отказаны все, иначе 0 |
| `allow --memory <имя>` | `allowMemory` | `Allowed: project knowledge goes to "<имя>".`; если сброшен непустой список — ещё ` N entries recorded as sent to "<прежнее>" are no longer tracked.` Без `--memory` или с пустым именем: `allow needs --memory <name>: the memory as the agent sees it`, код 2 |
| `deny` | `denyMemory` | `Recorded: project knowledge is not saved to the agent's memory.` |
| `none` | `noMemory` | `Recorded: no memory is connected to this agent.` |
| `clear` | `startClear` | `Clearing started: N entries to remove. archivist memory pending lists them.` или `Nothing to clear: no entries are recorded as sent.` |
| другое | — | `Usage: archivist memory [status|pending [--json] [--retry]|done <mark…>|skip <mark…>|allow --memory <name>|deny|none|clear]`, код 2 |

`pending --json` печатает один объект: `enabled`, при выключателе `reason`, затем поля `Pending` (`consent`, `memory`, `clearing`, `save`, `remove`, `waiting`, `more`, `deferred`). При выключателе `save` и `remove` пусты, `waiting` и `more` равны 0. Без `--json` — строка `Consent: …` как в статусе, блоки `Save (N):` и `Remove (N):` со строками `  <метка> <ключ> — <заголовок>` и итог `N more wait; N deferred`; текст записей в этот вид не входит. Выключатель действует только на `pending` и строку-напоминание: остальные подкоманды работают и в выключенном проекте, чтобы человек мог ответить и очистить.

- [ ] **Step 1: Написать падающие тесты `test/memory-cli.test.ts`**

Заготовка: `const run = (io: Io, ...args: string[]) => memoryCommand(io, args, { project: async () => project });` и журнал из `gotcha` и `command`, как в задании 2.

```ts
it("answers and creates nothing in a project Archivist has not touched", async () => {
  const io = memoryIo();
  expect((await run(io, "status")).code).toBe(0);
  expect(JSON.parse((await run(io, "pending", "--json")).text)).toMatchObject({ enabled: true, consent: "unasked", save: [], remove: [], waiting: 0 });
  expect(io.files.size).toBe(0);
});
it("gives no entry text until the human said yes", async () => {
  const io = await withLedger(gotcha, command);
  expect((await run(io, "pending", "--json")).text).not.toContain("tsc -p tsconfig.mod.json");
  await run(io, "allow", "--memory", "openviking");
  const work = JSON.parse((await run(io, "pending", "--json")).text);
  expect(work.save.map((s: { mark: string }) => s.mark)).toEqual([`cmd-1@${ts}`, `gk-1@${ts}`]);
  expect(work.save[1].text).toContain("tsc -p tsconfig.mod.json");
});
it("marks work done and stops handing it out", async () => {
  const io = await withLedger(gotcha);
  await run(io, "allow", "--memory", "openviking");
  expect(await run(io, "done", `gk-1@${ts}`)).toEqual({ text: "done: 1", code: 0 });
  expect(JSON.parse((await run(io, "pending", "--json")).text).waiting).toBe(0);
});
it("fails when every mark is refused, and says why", async () => {
  const io = await withLedger(gotcha);
  await run(io, "allow", "--memory", "openviking");
  expect(await run(io, "done", "gk-1@1999")).toEqual({ text: "done: 0\n  · gk-1@1999: changed since it was handed out", code: 1 });
  expect((await run(io, "skip")).code).toBe(2);
});
it("answers a switched-off project with the reason and empty lists", async () => {
  const io = await withLedger(gotcha);
  await io.write(".archivist/config.json", '{"memory":{"enabled":false}}');
  expect(JSON.parse((await run(io, "pending", "--json")).text)).toMatchObject({ enabled: false, reason: "memory carry-over is off for this project (memory.enabled: false in .archivist/config.json)", save: [], waiting: 0 });
});
it("brings deferred work back with --retry", async () => {
  const io = await withLedger(gotcha);
  await run(io, "allow", "--memory", "openviking");
  await run(io, "skip", `gk-1@${ts}`);
  expect(JSON.parse((await run(io, "pending", "--json")).text)).toMatchObject({ waiting: 0, deferred: 1 });
  expect(JSON.parse((await run(io, "pending", "--json", "--retry")).text).save).toHaveLength(1);
});
it("says what stops being tracked when the memory changes", async () => {
  const io = await withLedger(gotcha);
  await run(io, "allow", "--memory", "openviking");
  await run(io, "done", `gk-1@${ts}`);
  expect((await run(io, "allow", "--memory", "mem0")).text).toBe('Allowed: project knowledge goes to "mem0". 1 entries recorded as sent to "openviking" are no longer tracked.');
});
it("clears in batches and ends on its own", async () => {
  const io = await withLedger(gotcha);
  await run(io, "allow", "--memory", "openviking");
  await run(io, "done", `gk-1@${ts}`);
  expect((await run(io, "clear")).text).toBe("Clearing started: 1 entries to remove. archivist memory pending lists them.");
  expect(JSON.parse((await run(io, "pending", "--json")).text)).toMatchObject({ consent: "no", clearing: true, save: [], remove: [{ mark: "gk-1@removed" }] });
  await run(io, "done", "gk-1@removed");
  expect(JSON.parse((await run(io, "pending", "--json")).text)).toMatchObject({ clearing: false, remove: [] });
  expect((await run(io, "clear")).text).toBe("Nothing to clear: no entries are recorded as sent.");
});
it("refuses allow without a name and unknown subcommands", async () => {
  expect((await run(memoryIo(), "allow")).code).toBe(2);
  expect((await run(memoryIo(), "sync")).code).toBe(2);
});
```

`withLedger(...entries)` — местная функция: `memoryIo()` плюс `appendLedger`.

В `test/antigravity.test.ts`, в существующий тест собранного CLI, добавить после `add`: вывод `add` заканчивается строкой, начинающейся с `Archivist memory:`; `memory none` отвечает `Recorded: no memory is connected to this agent.`; следующий `add` другой записи строки `Archivist memory:` не содержит.

В `test/opencode.test.ts`: `runCommand(io, "memory status", cli)` не бросает «Use Archivist commands…».

В `test/health.test.ts`: при состоянии `codex` с согласием «да», памятью `openviking`, одной отправленной и одной ожидающей записью `healthText` содержит `## Memory` и строку `- codex: consent yes ("openviking"), 1 in memory, 1 waiting, 0 to remove, 0 deferred`, а в «What to do» — `the Archivist memory skill: 1 entries wait to reach the agent's memory`. Без файла состояния раздела `## Memory` нет.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `npx vitest run --exclude '.claude/**' test/memory-cli.test.ts test/health.test.ts test/opencode.test.ts`
Expected: FAIL (`src/cli/memory.ts` нет; `memory` не в списке команд OpenCode; раздела в health нет).

- [ ] **Step 3: Реализовать `memoryCommand`, `originRemote`, `memorySeed`**

По таблице выше. Флаги разбирать `parseOptions` из `core/args.ts`.

- [ ] **Step 4: Подключить к `src/cli/main.ts`**

- `HELP`: после `recall` добавить

```
  memory [status]       what the agent's memory holds of this project, what waits, and the consent
  memory pending [--json] [--retry]
                        the work for the memory skill: entries to save and to remove, twenty at a time
  memory done|skip <mark…>
                        report what was carried over, or what the memory tool cannot do
  memory allow --memory <name> | deny | none | clear
                        the human's answer about saving to memory; clear removes what was saved
```

- `case "memory"`: `project` — `config.memory.project`, если он не `"auto"`, иначе `projectId(originRemote(io.root), io.root)`; `seed` — `memorySeed(io.root)`; напечатать `text` (в `stderr` при ненулевом коде), вернуть `code`.
- После `add`, `apply`, `edit`, `deprecate` с кодом 0 напечатать `memoryReminder(io, "command", memorySeed(io.root))`, если строка есть. После `skip` строки нет.
- `uninstall`: до удаления прочитать `loadMemoryPlatforms(io)`; после — для каждой платформы с непустым `sent` напечатать `N entries stay in "<имя>" (<платформа>): the Archivist memory skill with clear removes them.`

- [ ] **Step 5: Раздел памяти в `healthText`**

`src/core/maintenance.ts`: после «Entries in use», если `loadMemoryPlatforms(io)` непуст, добавить `## Memory` и по строке на платформу `- <платформа>: consent <yes ("<имя>")|not asked|no|no memory connected>, N in memory, N waiting, N to remove, N deferred` (счёт — `memoryCounts`). В «What to do»: при согласии «да» и ожидающих записях хотя бы на одной платформе — `the Archivist memory skill: N entries wait to reach the agent's memory`; при `rules.files: false` и пустом `sent` на всех платформах — `rule files are off and no agent memory has received the entries: no agent sees them (run the Archivist memory skill, or set rules.files to true)`.

- [ ] **Step 6: OpenCode**

`src/adapters/opencode/commands.ts`: добавить `"memory"` в `ALLOWED`. `src/adapters/opencode/index.ts`: в описании инструмента после `analysis status|enable|disable` дописать `, memory [status|pending --json|done <marks>|skip <marks>|allow --memory <name>|deny|none|clear]`.

- [ ] **Step 7: Собрать и проверить**

Run: `npm run typecheck && npm run build && npx vitest run --exclude '.claude/**'`
Expected: без ошибок (тест собранного CLI Antigravity читает свежую сборку).

Run: `npm run validate:codex && npm run validate:opencode && npm run validate:antigravity`
Expected: три строки «verified».

- [ ] **Step 8: Commit**

```bash
git add -A src test plugin plugin-codex plugin-opencode plugin-antigravity
git commit -m "Add the archivist memory command and its reminder line"
```

---

### Task 4: Строка на старте сессии в четырёх адаптерах

**Files:**
- Modify: `src/adapters/codex/hooks.ts`, `src/adapters/antigravity/hooks.ts`, `src/adapters/opencode/knowledge.ts`, `src/adapters/opencode/index.ts`, `src/adapters/claude/mod/register.ts`, `src/core/status.ts`
- Test: `test/codex.test.ts`, `test/antigravity.test.ts`, `test/opencode.test.ts`, `test/status.test.ts`, `test/memory-mod.test.ts` (новый); `test/helpers.ts`, `test/privacy-gaps.test.ts`

**Interfaces:**
- Consumes: `memoryReminder`, `memoryWaiting`, `memoryOff`, `memoryCounts`, `reminderLine`, `loadMemoryState`, `memoryStatusText`, `projectId`, `MemorySeed` (задание 2); `memorySeed` (задание 3).
- Produces: `countsText(entries: number, queued: number, forMemory?: number): string | undefined`; `knowledge(io: Io, touched?: string[], seed?: MemorySeed): Promise<string>`; `fakeMod` и `loadMod` в `test/helpers.ts`.

Поведение:

- **Codex.** В `handleHook` на `SessionStart` строка `memoryReminder(io, "start", memorySeed(io.root))`, если есть, дописывается последней строкой `additionalContext`.
- **Antigravity.** То же в `systemMessage`. При пустом журнале hook по-прежнему возвращает `{}`.
- **OpenCode.** `knowledge` дописывает строку последней. Журнал и `stale` у неё уже загружены, поэтому строка собирается из `memoryOff(config)`, `loadMemoryState(io, seed)`, `memoryCounts` и `reminderLine(consent, save + remove, "start")`. `index.ts` передаёт `memorySeed(io.root)`.
- **Claude Code.** Проверено по `types/claude-code/index.d.ts`: событие `classic.SessionStart` принимает в ответе `additionalContext: string[]` (`ClassicResultFields.SessionStart`) и срабатывает без настроенных hooks. Мод регистрирует `on('classic.SessionStart', …)`: вызывает `next(e)`, и если `memoryReminder(io, "start", seed)` дал строку, возвращает ответ с этой строкой, добавленной в `additionalContext`. Каталог проекта: `root`, а если он ещё пуст — `await $.session.root()`. Цепочка заканчивается `.catch(($, e, next) => next(e))`, как у остальных. Кроме того, `refreshStatus` передаёт в `countsText` третьим аргументом число ожидающих при согласии «да» (иначе 0), и строка состояния получает хвост ` · N for memory`.
- **`/archivist memory` в моде.** Любой аргумент: текст `memoryStatusText({ io, project, seed })` и последняя строка `Carrying entries to memory is the agent's job: run the archivist:memory skill.` В `argumentHint` вернуть `|memory`. Для этого в мод возвращаются функции верхнего уровня `gitOutput($, base, args)` и `memoryProject($, base, config)` (как до задания 1) и добавляется `modSeed($, base): MemorySeed`: основная копия из `git rev-parse --path-format=absolute --git-common-dir`, чтение через `$.fs.exists` и `$.fs.read`; если основная копия и есть `base`, результат `undefined`.

- [ ] **Step 1: Вынести заготовку мода в помощники**

Перенести `fakeMod` из `test/privacy-gaps.test.ts` в `test/helpers.ts` и добавить `loadMod(files)`: сбрасывает модули, импортирует `register`, собирает обработчики и возвращает `{ $, store, fire }`, где `fire(name, e, next?)` принимает свой `next` (по умолчанию прежний из `privacy-gaps`). В `process.run` заготовки ответ `exitCode: 1` для команд `git`, чтобы `gitOutput` давал `undefined`. `test/privacy-gaps.test.ts` перевести на эти помощники; его тесты должны проходить без изменений в утверждениях.

- [ ] **Step 2: Написать падающие тесты**

Во всех тестах состояние с согласием «да» и памятью `openviking` кладётся в `.archivist/.local/agent-memory.json` для нужной платформы, в журнале одна действующая запись.

- `test/codex.test.ts`: `additionalContext` ответа на `SessionStart` заканчивается строкой `Archivist memory: 1 entry is waiting. Run the Archivist memory skill to carry it to the memory connected to this agent.` (с переводом строки после неё); при согласии «не спрошено» подстроки `Archivist memory:` нет.
- `test/antigravity.test.ts`: то же для `injectSteps[0].systemMessage.systemMessage`; при пустом журнале и согласии «да» ответ `{}`.
- `test/opencode.test.ts`: `knowledge(io)` заканчивается этой строкой; после `updateMemoryState(io, noMemory)` строки нет; при `{"memory":{"enabled":false}}` строки нет.
- `test/status.test.ts`: `countsText(3, 1, 2)` равен `"📚 3 entries · 1 to review · 2 for memory"`; `countsText(3, 0, 0)` равен `"📚 3 entries"`; `countsText(0, 0, 2)` равен `"📚 0 entries · 2 for memory"`.
- `test/memory-mod.test.ts`:
  - `fire("classic.SessionStart", { source: "startup" })` с `next`, возвращающим `{ additionalContext: ["other"] }`, даёт `additionalContext` из двух строк: `"other"` и строка-напоминание;
  - при согласии «не спрошено» ответ равен ответу `next`;
  - `fire("command.run", { args: "memory" })` возвращает текст со строками `Consent: yes, memory "openviking"` и `Carrying entries to memory is the agent's job: run the archivist:memory skill.`;
  - после `session.start` последний вызов `$.ui.status` получил текст с ` · 1 for memory` (в заготовке `ui.status` записывает аргумент).

- [ ] **Step 3: Убедиться, что тесты падают**

Run: `npx vitest run --exclude '.claude/**' test/codex.test.ts test/antigravity.test.ts test/opencode.test.ts test/status.test.ts test/memory-mod.test.ts test/privacy-gaps.test.ts`
Expected: новые тесты FAIL, `privacy-gaps` PASS.

- [ ] **Step 4: Реализовать в адаптерах и `countsText`**

По разделу «Поведение». `countsText`: хвост ` · N for memory` при `forMemory > 0`; строка появляется, если хоть одно из трёх чисел не ноль.

- [ ] **Step 5: Проверить**

Run: `npm run typecheck && npm run build && npx vitest run --exclude '.claude/**'`
Expected: без ошибок. `tsc -p tsconfig.mod.json` (часть `typecheck`) подтверждает, что `classic.SessionStart` и `additionalContext` есть в типах мода.

Run: `npm run validate:codex && npm run validate:opencode && npm run validate:antigravity`
Expected: три строки «verified».

- [ ] **Step 6: Commit**

```bash
git add -A src test plugin plugin-codex plugin-opencode plugin-antigravity
git commit -m "Tell the agent at session start what waits for memory"
```

---

### Task 5: Навык `memory` и шаги в остальных навыках

**Files:**
- Create: `plugin/skills/memory/SKILL.md`, `plugin-codex/skills/memory/SKILL.md`, `plugin-opencode/skills/memory/SKILL.md`, `plugin-antigravity/skills/archivist-memory/SKILL.md`
- Modify: `triage`, `remember`, `decide` в четырёх пакетах (12 файлов `SKILL.md`); `recall` в `plugin-codex`, `plugin-opencode`, `plugin-antigravity`
- Modify: `scripts/validate-codex.mjs`, `scripts/validate-opencode.mjs`, `scripts/validate-antigravity.mjs`, `src/adapters/opencode/skills.ts`
- Test: `test/opencode.test.ts` (число зарегистрированных навыков, если тест его считает)

**Interfaces:**
- Consumes: команды `archivist memory …` и строка `Archivist memory: …` (задания 2 и 3).
- Produces: навык `memory` (`archivist:memory` в Claude Code, `memory` в Codex, `archivist-memory` в OpenCode и Antigravity).

- [ ] **Step 1: Сделать проверки падающими**

Добавить `"memory"` в списки навыков в `scripts/validate-codex.mjs` и `scripts/validate-opencode.mjs`, `"archivist-memory"` в `scripts/validate-antigravity.mjs`, `"memory"` в список в `src/adapters/opencode/skills.ts`.

Run: `npm run validate:codex; npm run validate:opencode; npm run validate:antigravity`
Expected: три ошибки чтения `skills/…/SKILL.md`.

- [ ] **Step 2: Написать `plugin/skills/memory/SKILL.md`**

````markdown
---
description: Carry Archivist's project knowledge to the memory connected to this agent — save new and changed entries, remove retired ones. Use when an Archivist command ends with a line starting "Archivist memory:", when the session starts with that line, or when the user asks to save, sync or clear project knowledge in memory.
argument-hint: "[retry|clear]"
---

Carry Archivist's entries to the memory system connected to you. Archivist keeps the books: what is in memory, what waits, what must go. You do the saving with your own memory tool.

A memory here is a connected system that other agents or projects read: an MCP server or a memory plugin. Your own note files for this project do not count.

Argument: $ARGUMENTS

1. Get the work:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory pending --json
```

   With the argument `retry`, add `--retry`. With the argument `clear`, first run `"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory clear`.

   If `enabled` is false, say the `reason` in one line and stop.

2. Settle which memory, and whether you may use it. When `clearing` is true, skip this step.
   - No memory system is connected: run `"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory none`, say so in one line and stop.
   - A memory is configured but does not answer: mark nothing, say so and stop.
   - Several are connected: ask the user which one to use.
   - `consent` is `no` or `none` and the user did not call this skill themself: stop and say nothing.
   - Ask the user once, naming the memory, whether to save this project's knowledge there, when `consent` is `unasked`, when the memory you would use is not the one in `memory`, or when the user called this skill themself while `consent` is `no` or `none`. On a yes run `"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory allow --memory "<name>"`, with the name of the MCP server or plugin exactly as you see it, and get the work again. On a no run `"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory deny` and stop.
   - `waiting` is 0: say in one line that nothing waits and stop.

3. Save. For each item in `save`, look in memory for an item with its `key`, or with the same `Archivist <id>` in its last line:
   - found, with the same `updated` as the last line of `text`: write nothing;
   - found, older: replace it with `text`;
   - not found: add `text` under `key`.

   Save `text` word for word. If the tool has a mode that extracts or rewrites facts, turn it off. If the tool separates personal from shared memory, use the project's shared memory. Search for the whole batch in one query when the tool allows it.

4. Remove. For each item in `remove`, delete the memory item with that `key`, if the tool can delete.

5. Report what happened:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory done <mark> <mark> …
"${CLAUDE_PLUGIN_ROOT}/bin/archivist" memory skip <mark> <mark> …
```

   `done` takes the marks of what is now true in memory: saved, found up to date, deleted, or already absent. `skip` takes the marks of what the tool cannot do: it has no delete, or it refuses the same item again. After a connection error stop: do not try the rest and skip nothing, it waits for next time.

6. One batch per call: do not fetch the next one. The argument `clear` is the exception: repeat steps 1, 4 and 5 until `remove` is empty.

7. End with one line: how many were saved, removed and deferred, and how many still wait (`more`).

Never edit `.archivist/` by hand.
````

- [ ] **Step 3: Написать три остальных варианта**

Тот же текст с отличиями:

| Пакет | Frontmatter | Как вызвать CLI | Аргумент |
|---|---|---|---|
| `plugin-codex/skills/memory` | `name: memory`, `description:` та же, `argument-hint` тот же | `node "<plugin-root>/bin/archivist" memory …`; последним абзацем: `Resolve the installed plugin root from this skill's location (two directories above its folder). Use that absolute path if PLUGIN_ROOT is not present in the shell. Do not guess the cache path.` | `Argument: the user's request (retry, clear, or nothing).` |
| `plugin-opencode/skills/memory` | `name: archivist-memory`, `description:` в двойных кавычках как строка JSON (её разбирает `registerSkills`), без `argument-hint` | вместо блоков `bash`: `call the archivist tool with command \`memory pending --json\`` и так для каждой команды | как у Codex |
| `plugin-antigravity/skills/archivist-memory` | `name: archivist-memory`, `description:` та же | `node "<plugin-root>/bin/archivist" memory …`; перед шагом 1: `Resolve <plugin-root> as two directories above this skill file (or $PLUGIN_ROOT if set).` | как у Codex |

Строки `CLAUDE_PLUGIN_ROOT` и `$ARGUMENTS` остаются только в варианте Claude Code.

- [ ] **Step 4: Добавить последний шаг в `triage`, `remember`, `decide`**

В конец каждого из 12 файлов, отдельным абзацем (в нумерованных навыках — следующим пунктом):

`Last: if the output of an Archivist command above ended with a line starting "Archivist memory:", run the <имя> skill before you finish.`

Имя: `archivist:memory` в `plugin/`, `memory` в `plugin-codex/`, `archivist-memory` в `plugin-opencode/` и `plugin-antigravity/`.

- [ ] **Step 5: Добавить строку в `recall` трёх пакетов**

В конец `plugin-codex/skills/recall/SKILL.md`, `plugin-opencode/skills/recall/SKILL.md`, `plugin-antigravity/skills/archivist-recall/SKILL.md`:

`After the journal, search the memory connected to you, if there is one, for the same words, and say which source each finding came from.`

- [ ] **Step 6: Проверить**

Run: `npm run build && npm run validate:codex && npm run validate:opencode && npm run validate:antigravity`
Expected: три строки «verified».

Run: `npx vitest run --exclude '.claude/**'`
Expected: PASS. В `test/opencode.test.ts` рядом с проверкой `archivist-triage` добавить такую же для `archivist-memory`.

Run: `npm run validate`
Expected: плагин Claude Code проходит проверку. Если `claude` нет в PATH, шаг пропускается и это указывается в отчёте о задании: CI выполнит проверку сам.

Run: `grep -rn "CLAUDE_PLUGIN_ROOT\|\$ARGUMENTS" plugin-codex/skills plugin-opencode/skills plugin-antigravity/skills`
Expected: пусто.

- [ ] **Step 7: Commit**

```bash
git add -A plugin plugin-codex plugin-opencode plugin-antigravity scripts src test
git commit -m "Add the memory skill on all four platforms"
```

---

### Task 6: Документация на трёх языках

**Files:**
- Modify: `docs/ru/memory.md`, `docs/en/memory.md`, `docs/zh-CN/memory.md` (переписать)
- Modify: `docs/{ru,en,zh-CN}/claude-code.md`, `codex.md`, `opencode.md`, `antigravity.md`, `cli.md`, `configuration.md`, `privacy.md`, `how-it-works.md`, `development.md`, `README.md`
- Modify: `README.md`, `README.en.md`, `README.zh-CN.md`, `docs/memory.md`, `SECURITY.md`, `plugin-opencode/README.md`, `plugin-antigravity/README.md` (последние три — если упоминают память, mem0 или OpenViking)
- Test: `test/docs.test.ts`

**Interfaces:**
- Consumes: поведение заданий 1–5.
- Produces: ничего для кода.

Структура `memory.md` (заголовки ru; в en и zh-CN те же уровни в том же порядке, иначе тест паритета падает):

```
# Внешняя память
## Зачем
## Как это работает
## Согласие
## Когда агент переносит
## Команды
## Что уходит в память
## Чего Archivist не гарантирует
## Если память подключили позже или сменили
## Переход с прямого подключения
## Настройки проекта
```

Что должно быть сказано:

- **Как это работает.** Записи сохраняет агент той памятью, которая к нему подключена; Archivist ни к чему не подключается и ведёт учёт в `.archivist/.local/agent-memory.json` отдельно для каждой платформы. Ключ `archivist/<проект>/<id>`, подпись последней строкой, порция 20 записей.
- **Согласие.** Таблица четырёх состояний из дизайна; вопрос задаётся один раз на копию проекта и платформу и только во время работы с Archivist; согласие привязано к имени памяти.
- **Когда агент переносит.** После `triage`, `remember`, `decide`; строка на старте сессии и куда она попадает на каждой платформе. В Claude Code записи, применённые фоновым анализом, уходят в память после следующей работы с Archivist.
- **Команды.** Таблица `archivist memory …` из дизайна, метки, `--retry`, `clear`.
- **Чего Archivist не гарантирует.** Доставку, дословность, удаление; куда попадут записи, решает память агента, и в чужое облако проект может уйти, если такая память подключена; куратор память не читает.
- **Если память подключили позже или сменили.** Вызвать навык `memory`.
- **Переход с прямого подключения.** Опции `/config` и команды `sync|on|off` убраны; кто хочет убрать старые элементы кодом, делает `/archivist memory clear` до обновления; старые элементы несут ту же подпись и засчитываются без записи. Номер версии не называть: его выбирает автор.
- **Настройки проекта.** `memory.enabled`, `memory.project`.

Остальные страницы:

- **Страницы платформ:** навык `memory` в «Команды и навыки», строка на старте в «Как это работает в X». В `claude-code.md` убрать опции плагина для памяти и команды `sync|clear|on|off`; `/archivist memory` показывает статус; `/archivist recall` ищет только по журналу.
- **`cli.md`:** команда `memory` в общих командах; убрать упоминание `/archivist memory clear` при `uninstall`.
- **`configuration.md`:** убрать опции плагина; оставить `memory.enabled` и `memory.project` с новым смыслом.
- **`privacy.md`:** куда попадут записи, решает память, подключённая к агенту; Archivist этого не знает и не проверяет; согласие спрашивается до первого сохранения; что делать, если память подключили позже или сменили.
- **`how-it-works.md`:** шаг переноса в память в жизненном цикле; убрать чтение памяти куратором.
- **`development.md`:** структура `src/core/` без удалённых файлов; в глоссарий добавить «метка / mark / 标记», «порция / batch / 批次», «согласие / consent / 同意».
- **Три README:** строка про платформы (сейчас «только Claude Code поддерживает внешнюю память») — память работает на всех четырёх, переносит агент; строка таблицы документации; ответы FAQ про ключ API и про то, что уходит с машины; раздел статуса и планов — убрать очередь адаптеров и сверку правок.
- **`docs/memory.md`** (указатель со старыми якорями): заголовки не менять, ссылки направить так: «Принцип…» → `ru/memory.md#как-это-работает`; «OpenViking» и «mem0» → `ru/memory.md#переход-с-прямого-подключения`; «Другие системы памяти» → `ru/memory.md#как-это-работает`; «Настройки и команды» → `ru/memory.md#команды`; «Что дальше» → `ru/memory.md`.

- [ ] **Step 1: Найти все упоминания**

Run: `grep -rniE "mem0|openviking|/config|memory (sync|on|off)|внешн.. памят|external memory|外部记忆|Hindsight|supermemory" README*.md SECURITY.md CONTRIBUTING.md docs/ru docs/en docs/zh-CN docs/memory.md plugin-opencode/README.md plugin-antigravity/README.md`
Expected: список мест для правки. `CHANGELOG.md`, `PLAN.md`, `docs/superpowers/`, `docs/spikes.md`, `docs/codex-plan.md` не трогаются.

- [ ] **Step 2: Написать русский текст**

`docs/ru/memory.md` целиком и правки остальных русских страниц и `README.md`.

- [ ] **Step 3: Перевести на en и zh-CN**

По глоссарию из `docs/ru/development.md`. Код, команды, пути и строки вывода совпадают во всех языках байт в байт. В zh-CN пробел между иероглифами и латиницей, полноширинная пунктуация в тексте.

- [ ] **Step 4: Обновить указатель и тест**

`docs/memory.md` по карте выше. Список якорей `docs/memory.md` в `test/docs.test.ts` не меняется: заголовки указателя остаются.

- [ ] **Step 5: Проверить**

Run: `npx vitest run --exclude '.claude/**' test/docs.test.ts`
Expected: PASS — ссылки, якоря, паритет страниц и уровней заголовков.

Run: `grep -rniE "mem0|openviking" README*.md docs/ru docs/en docs/zh-CN`
Expected: только раздел «Переход с прямого подключения» и его переводы, а также общие упоминания систем памяти как примеров того, что можно подключить к агенту.

- [ ] **Step 6: Commit**

```bash
git add -A README.md README.en.md README.zh-CN.md SECURITY.md docs plugin-opencode/README.md plugin-antigravity/README.md test/docs.test.ts
git commit -m "Document agent-carried memory in three languages"
```

---

## Проверка всей ветки

- [ ] `npm run typecheck && npx vitest run --exclude '.claude/**' && npm run build` — без ошибок.
- [ ] `npm run validate:codex && npm run validate:opencode && npm run validate:antigravity` — три строки «verified».
- [ ] `git status --short` после сборки пуст: собранные пакеты закоммичены.
- [ ] `git diff 9d1fffa --stat -- package.json CHANGELOG.md` пуст: версия и журнал изменений не тронуты.
- [ ] Утечки в изменённых файлах: `git diff 9d1fffa --name-only | xargs grep -nIE "/Users/[a-z]|/private/tmp|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|@gmail\.com|sk-[A-Za-z0-9]{20}"` — пусто.
- [ ] Сверка с разделом «Проверка» дизайна по пунктам: списки, метки, отклонение устаревшей метки, порция, переходы согласия, смена имени памяти, отложенные записи и `--retry`, запись без доказательств, очистка порциями, выключатели, строка-напоминание и строка на старте для каждого адаптера.
- [ ] Не покрыто тестами и остаётся живой проверке пользователя: сохраняет ли агент дословно, находит ли элемент по подписи, сколько вызовов инструмента уходит на запись, одинаково ли агент называет память от сессии к сессии, доходит ли `additionalContext` из `classic.SessionStart` до агента в Claude Code.

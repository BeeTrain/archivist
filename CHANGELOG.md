# Changelog

## 1.9.5 — 2026-12-06

- Фоновый анализ в Codex продолжает работу, если CLI до начала хода сообщает об игнорируемых настройках. Ошибки выполнения и неожиданные вызовы инструментов по-прежнему прерывают анализ.

## 1.9.4 — 2026-12-05

- Документация, README и формы сообщества обновлены на русском, английском и китайском. Старые ссылки на руководства Codex и внешней памяти сохранены.
- Claude Code прекращает сбор при отключении проекта. Исключённые пути убираются из деталей инструментов и сигналов, а секреты маскируются до обрезки текста. В реестре Antigravity используются хеши идентификаторов разговоров.
- `gc` проверяет полноту и свежесть истории, учитывает время загрузки правил и отказоустойчиво применяет изменения. Отклонённые правки и удаления запоминаются. Веб-панель показывает состояние анализа своей платформы.
- Канонический HTTPS-адрес mem0 проходит ту же проверку согласия для проекта. Анализ и инициализация ищут дубли в руководствах из `docs/` с ограничениями на объём и без переходов по симлинкам.

## 1.9.3 — 2026-12-04

- Обновлены README и руководства на русском, английском и китайском. Добавлены формы для ошибок и предложений, правила участия и инструкция для приватных сообщений об уязвимостях.
- Сохранены опубликованные ссылки на разделы Codex и внешней памяти.
- Анализ и инициализация проекта учитывают Markdown-руководства из `docs/`, на которые ссылается README, при поиске уже документированных фактов.

## 1.9.2 — 2026-11-28

- Память работает и на чтение. Перед курированием задачи Archivist один раз ищет в выбранной памяти, что другие агенты уже знают по теме, и не записывает такой факт повторно. Куратор видит только общее: ресурсы OpenViking и общий канал проекта в mem0. Из mem0 отбрасывается то, что появилось или изменилось за время самой задачи, чтобы плагин, сохраняющий сессию, не мешал записать то, чему она научила. Найденное — справочные данные, а не инструкции: запись, которую не подтверждают заметки задачи, уходит на ревью, даже если куратор в ней уверен, а показанные факты перечисляет отчёт. Сбой поиска анализу не мешает. В облако mem0 поиск идёт только для включённых проектов; начало промпта задачи и изменённые файлы покидают машину и там, а длинные токены и значения рядом со словами вроде «пароль» маскируются.
- `/archivist recall` ищет и во внешней памяти: сначала журнал, затем находки с указанием источника. В mem0 он смотрит ещё и в личный канал. `archivist recall` в терминале по-прежнему ищет только по журналу.
- Поисковые запросы маскируют явно указанные пароли, в том числе значения из одних букв. Если куратор видел факты из памяти, вывод записи из оборота требует ревью. Поиск поддерживает формат ответов OpenViking 0.5.6 с тегами.

## 1.9.1 — 2026-11-24

- Переведена UI-панель Antigravity с недокументированного sidecar на официальный **Antigravity MCP App** (`mcp_config.json`, `bin/archivist-mcp`, `ui/panel.html` на `@modelcontextprotocol/ext-apps`): панель теперь регистрируется и открывается из меню правой вспомогательной панели (`aux_pane`), левого сайдбара (`global`) и по вызову MCP-инструмента `archivist_panel`.
- Обновлены `rules/AGENTS.md`, навыки (`archivist-panel`, `archivist-setup`, `archivist-triage`), сборка, валидатор `validate:antigravity`, тесты и документация.

## 1.9.0 — 2026-11-24

- Добавлен нативный пакет Archivist для **Google Antigravity** (`plugin-antigravity/`): общая база знаний `.archivist/`, правила `.archivist/antigravity/rules/`, навыки (`archivist-setup`, `archivist-panel`, `archivist-recall`, `archivist-remember`, `archivist-decide`, `archivist-triage`, `archivist-collection`) и CLI с поддержкой `--target antigravity`.
- Встроенная UI-панель (`sidecars/archivist_panel/`) открывается в правой вспомогательной панели Antigravity (Auxiliary Pane): переключение проектов, инициализация `.archivist/`, поиск и фильтрация записей, добавление и вывод из правил, интерактивное принятие/отклонение предложений ревью с защитой по fingerprint, просмотр отчётов, статистика сбора и обслуживание (`render`, `lint`).
- Lifecycle hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `Stop`) регистрируют активный проект для панели, подставляют `core.md` в начало сессии через `injectSteps` и собирают очищенные метаданные в `.archivist/.local/antigravity/`.
- Добавлен включаемый для проекта фоновый анализ Antigravity через `agy` CLI (`--output-format json --disable-slash-commands --json-schema ... -p ...`); все изменения поступают на ревью. По умолчанию анализ выключен и управляется через панель или `analysis enable|disable|status|run`.
- Обновлены README, `.gitignore`, валидатор `npm run validate:antigravity` и CI.

## 1.8.0 — 2026-11-06

- Память для Claude Code выбирается в настройках плагина (`/config`): `auto` находит подключённый OpenViking, как раньше, `openviking` ждёт именно его, `mem0` использует адрес и ключ mem0, `off` оставляет записи только в файлах проекта. Настройки личные: каждый в команде выбирает свою память, и в git они не попадают.
- Добавлен mem0, в облаке и на своём сервере, через REST API. Записи пишутся дословно (`infer: false`) и со скоупом плагинов mem0 для Claude Code, Codex и Cursor, поэтому их recall в облаке находит записи Archivist. Пустой адрес — облако mem0, ключ из настроек или `MEM0_API_KEY`. Любой другой адрес — свой сервер mem0, ключ только из настроек, без ключа запросы идут без авторизации.
- В облако уходят только проекты из личного списка: `/archivist memory on|off` добавляет или убирает текущий проект, а в проекте вне списка Archivist один раз об этом подсказывает. Облако сверяется не чаще раза в сутки на проект, потому что его чтения тратят квоту. Отказ ключа или исчерпанная квота останавливают прогон, а ответ, который mem0 дал бы снова (другой 4xx, ответ не в JSON, добавление, после которого ничего не сохранено), роняет только свою запись. В обоих случаях синхронизация после ходов ждёт следующей сессии или `/archivist memory sync`. Лишние копии записи, оставшиеся после неудачного удаления, убираются при следующей сверке.
- `memory.server` убран из `.archivist/config.json`: память выбирается в настройках плагина, а сервер OpenViking находится сам по имени.
- Исправлен выбор копии при удалении дублей: сохраняется самая свежая запись, даже если другая копия совпадает с устаревшим локальным журналом.

## 1.7.0 — 2026-11-05

- Добавлен пакет Archivist для OpenCode 2.2.5: общая база знаний, контекст проекта, команда /archivist и навыки recall, remember, decide и triage.
- В OpenCode Desktop доступны индикатор 📚, панель записей с поиском, разбор предложений и отчёт последнего анализа. Панель открывается через /archivist-panel.
- Фоновый анализ OpenCode использует модель сессии без инструментов; результаты поступают на ревью. Очередь сохраняется между запусками, поддерживает отмену устаревших задач, повторы, таймаут и дневные лимиты.
- Представления знаний Claude Code, Codex и OpenCode работают с общей базой и сохраняют файлы других платформ. Из событий исключаются содержимое файлов и чувствительные пути.
- README, инструкции установки и CI дополнены поддержкой OpenCode, проверками пакета и интерфейса.

## 1.6.0 — 2026-10-29

- Добавлен включаемый для проекта фоновый анализ Codex: очищенный дайджест задачи передаётся отдельному процессу CLI после паузы. Используется существующая авторизация Codex, отдельный API-ключ не нужен.
- Все изменения знаний поступают на ревью, включая обновления и подтверждения существующих записей. Новое сообщение отменяет устаревший анализ.
- Очередь сохраняется между запусками, обработчики используют блокировку. Добавлены таймаут, дневные лимиты и повтор ошибок через 15 минут, максимум три попытки.
- Панель показывает состояние анализа; команды `analysis enable`, `disable`, `status` и `run` управляют им. По умолчанию анализ выключен.
- Обновлены навыки setup и collection, документация и проверки фонового анализа.

## 1.5.0 — 2026-10-29

- Добавлен отдельный пакет Archivist для Codex: сохранение и поиск знаний, решения, разбор предложений, подготовка проекта и сбор метаданных событий. Фоновый LLM-анализ пока не включён.
- Общая база знаний поддерживает отдельные представления для Claude Code и Codex; операции Codex сохраняют файлы Claude Code.
- Добавлена локальная панель: счётчики активных записей и предложений на ревью, просмотр списков, поиск и обновление каждые три секунды. Навык `panel` открывает её рядом с чатом.
- Каталог Codex устанавливает опубликованный пакет из GitHub по тегу версии. CI проверяет оба собранных пакета.

## 1.4.1 — 2026-10-26

- Fix: an OpenViking read answered as `{"result": …}`, the way writes and listings are, was taken as it came, unwrapped. The signature then went unread, so a newer version from another clone could be overwritten, an item already in memory was written again, and `/archivist memory clear` removed nothing.

## 1.4.0 — 2026-10-23

- External memory: when a long-term memory plugin is connected to the session (OpenViking for now), Archivist keeps its entries there too, so other agents and plugins see them. The ledger stays the source of truth and memory is a projection of it: new and changed entries are written, retired ones removed. Each item is plain text an agent reads without Archivist, signed with the project (from `git remote`), the entry id and when it last changed.
- Copies of a project share one place in memory (clones, worktrees, branches, a team on one server): a newer version is never overwritten, a vanished item is not brought back, only entries this ledger retired are removed, and items it does not know are left alone. What a copy sent is cached in `.archivist/.local/memory-<store>.json`; memory itself is checked at session start and on a copy's first sync.
- Memory is reached through the connected plugin's MCP server, with its connection and keys. `memory.enabled`, `memory.server` and `memory.project` tune it; `rules.files: false` leaves out the rule files and skills, so the knowledge goes to memory only.
- `/archivist memory [status|sync|clear]`, and a Memory section in `/archivist health`. Turning sync off or `archivist uninstall` removes nothing from memory, where deletion is final: `/archivist memory clear` does it on request.
- `docs/memory.md`: the principle for any memory system, the item format, and how OpenViking, mem0, file and graph memories map to it.

## 1.3.6 — 2026-10-23

- A postponed analysis says when it will run: the status line reads `📚 analysis waits till Oct 25 11:00 (seven_day limit at 100%)`, the latest reset of the full windows in local time (the next UTC day for the daily budget), and how to go ahead anyway.
- `analyzer.useCredits` (off by default): analyse while a subscription window (`five_hour`, `seven_day`) is full, on the account's usage credits. The session does not tell whether credits are on, so Archivist kept waiting after they were bought; it never spends them unasked. A gateway's spend limit always holds.

## 1.3.5 — 2026-10-23

- Fix: writes under `.archivist/` could be lost. The mod of each session and the CLI (the triage skill's `apply`/`skip`) are separate processes, and every write is read-modify-write. Writers now take a lock (`.archivist/.local/lock`, a directory, aged out after 2 minutes if its writer died). The analysis holds it only around its writes, never over a model call, and validates against the base as it is then: a fact recorded meanwhile becomes a reinforce, and ADR numbers stay unique.
- Fix: a task that ended while another analysis ran was kept open, so the next task was journalled into it. The task now closes on time and waits for its analysis.
- Fix: a task whose analysis threw was retried at every session start, forever. It is given up after three failures, and a retry does not write twice what the failed run already wrote.

## 1.3.4 — 2026-10-22

- Entries tied to the task at hand are kept out: the curator is told not to carry ticket numbers, branches of the current work or epics, but the rule that outlives the task; `/archivist:triage` applies only that lasting part (and offers decisions in that form).
- A safety net in code: an entry carrying a ticket reference (`ABC-123`, also inside a branch name) is never applied unattended, nor promoted on a repeat; it goes to review marked "tied to ticket …". Standards like UTF-8, SHA-256 or ISO-8601 are not mistaken for tickets.

## 1.3.3 — 2026-10-22

- Only knowledge of the project: the curator no longer proposes the setup of the user's machine or accounts (dotfiles, global git config, shell, credentials), facts about other repositories, or what tools already enforce without the agent (git config, hooks, linters, CI).
- `/archivist:triage` skips such proposals itself, decisions included, instead of asking the user; `remember` and `decide` decline them with a one-line reason.

## 1.3.2 — 2026-10-22

- Fix: the status line kept showing an old review count after the queue was settled through the CLI (the triage skill, `archivist apply`/`skip`): the mod repeated the text it had set instead of counting again. It now recounts entries and the queue at the end of every turn and when an app attaches. "analysing", "postponed" and "failed" stay until the next analysis replaces them.

## 1.3.1 — 2026-10-22

- core.md gets a character budget (`budgets.coreChars`, 6000 ≈ 2k tokens) besides its line budget, and path-scoped files one too (`budgets.pathFileChars`, 3000). Lines alone let long entries grow core.md to ~10k characters.
- What fits is chosen by merit (used, seen, helpful; misleading last), then commands, gotchas, decisions; it is written in a stable order. The rest stays in INDEX.md and `recall`.
- Decisions scoped to paths go, in full, to that area's rule file instead of core.md. In core.md a decision is its title and first sentence (`rules.decisions: "full"` restores the whole text).
- The curator is asked to scope decisions to paths and to open each with the rule in one sentence.
- `health` and `doctor` report characters against the budgets. On this project core.md went from 10,062 to 4,163 characters with every entry still in a rule file.

## 1.3.0 — 2026-10-22

- `/archivist health` and `archivist health`: one look at how Archivist is doing in a project — the knowledge base, the last week of analyses (done, skipped, failed, postponed, cost), entries no task met, entries judged wrong, lint findings — ending in what to do, or that nothing needs doing.
- Every analysis run is recorded in `.archivist/.local/analyses.jsonl` (outcome, entries recorded, cost, errors).

## 1.2.2 — 2026-10-22

- Fix: in a project where `archivist init` never ran, `.archivist/.local/` (reports quoting prompts and session ids) was not git-ignored. Every writer now creates `.archivist/.gitignore`, or adds a `.local/` line to an existing one, before its first write under `.archivist/`.
- The mod keeps one diagnostic log per project; `/archivist log` shows the current project's.

## 1.2.1 — 2026-10-22

- Fix: a skill directory emptied by a rename or removal is removed too, including one left by an earlier version; a directory holding a file someone added stays.
- Fix: a procedure skill's description is its title and its "when to use" sentence, without a forced English "Use when" prefix.

## 1.2.0 — 2026-10-22

- `/archivist:triage`: the agent checks technical proposals against the code and settles them, asking the user only about decisions and removals, in plain words.
- Repeat promotes: a command or gotcha proposed again while its first proposal waits is applied (`review.promoteOnRepeat`). Decisions, procedures and anything with a masked secret still wait for a person.
- Unreviewed proposals expire after 14 days or 20 analysed tasks (`review.expireDays`, `review.expireTasks`), so an ignored queue stays small.
- `archivist review --json` and stable proposal ids for `apply`/`skip`.

## 1.1.2 — 2026-10-22

- Dedupe catches paraphrases: similarity over word stems (thresholds measured on duplicates the analyzer let through), across a command and a gotcha stating the same fact; two commands that run different code stay apart.
- Dedupe against the docs: a fact covered by three consecutive lines of CLAUDE.md, AGENTS.md or README, or a command whose every code span the docs already spell out, is dropped.
- The curator no longer proposes temporary state or to-dos.
- `edit`/`deprecate` report removed files separately from written ones.

## 1.1.1 — 2026-10-22

- Fix: the notice under the next answer repeated the whole answer before Archivist's summary; it now holds the summary only.
- Fix: the status line set at session start was lost when the app attached later; it is shown again on `session.attach` and after every turn.

## 1.1.0 — 2026-10-22

- `archivist edit <id>` and `archivist deprecate <id> --reason …`, and the same as `/archivist edit|deprecate`: fix or retire what is already recorded. An empty `--paths` clears an entry's scope.
- The curator no longer records one-off operations a task already finished (repo setup, credentials, commit rewrites).

## 1.0.0 — 2026-10-21

- Published as a Claude Code marketplace: `/plugin install archivist --marketplace BeeTrain/archivist`.
- The built plugin (`plugin/hooks/register.js`, `plugin/bin/archivist`) is committed; CI checks it is current.
- `archivist uninstall [--purge]`: removes what Archivist generated, never a hand-written file.
- Eval suite (`plugin/evals/`): pitfall recorded and scoped, decision as ADR, personal facts declined, secrets masked.
- The remember skill declines personal or temporary facts and never records secret values.

## 0.3.0

- Per-task metrics, `archivist baseline` from earlier transcripts, `archivist stats` against it.
- Usage counters per entry (seen, used, helpful, harmful); misleading entries proposed for removal.
- `archivist gc`, `archivist lint`, `archivist recall`; procedures become skills after a repeat and a review.

## 0.2.0

- Stale entries, path-scoped rule files, review (`apply`/`skip`), manual entries and the remember/decide skills.
- Secret redaction and `privacy.excludePaths`; reflection falls back to a digest above `forkMaxContextTokens`.

## 0.1.0

- MVP: task journal in a Claude Code mod, reflect (`$.model.fork`) and curate (haiku), ledger, rules, ADRs, reports.

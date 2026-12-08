# Разработка

[English](../en/development.md) · **Русский** · [简体中文](../zh-CN/development.md)

Эта страница о том, как собрать Archivist из исходников, проверить изменения и как устроен репозиторий. Для обычной установки всё это не нужно: собранные файлы лежат в git, и пакеты подключаются без сборки.

## Сборка

Нужен Node.js ≥ 20. Для сборки GUI OpenCode — 20.19+ или ≥ 22.12.

```bash
npm ci
npm run build
```

Сборка обновляет такие файлы:

| Файлы | Что это |
|---|---|
| `plugin/hooks/register.js` | мод Claude Code |
| `plugin/bin/archivist` | общий CLI |
| `plugin-codex/bin/archivist` | CLI и hooks Codex |
| `plugin-opencode/index.js`, `plugin-opencode/bin/archivist`, `plugin-opencode/ui/gui-experimental.cjs` | сервер, CLI и интерфейс OpenCode |
| `plugin-antigravity/bin/archivist`, `plugin-antigravity/bin/archivist-mcp`, `plugin-antigravity/ui/panel.html` | CLI и hooks, MCP-сервер и самодостаточный HTML MCP App для Antigravity |

Собранные файлы коммитятся вместе с исходниками, и CI проверяет, что они актуальны.

## Запуск из рабочей копии

- **Claude Code:**

  ```bash
  claude --plugin-dir ./plugin
  ```

  В десктоп-приложении путь к `plugin/` передаётся через переменную `CLAUDE_CODE_PLUGIN_DIRS`.
- **Codex.** Пакет лежит в `plugin-codex/`, каталог маркетплейса — в `.agents/plugins/marketplace.json`. Перед подключением выполните `npm run validate:codex`. Codex загружает установленный пакет из своего кэша. Поэтому сборка не обновляет ни профиль Codex, ни установленную копию, а изменения исходников не попадают в опубликованную установку.
- **OpenCode.** В репозитории уже есть `opencode.jsonc` с путём к `plugin-opencode/`: при открытии этого проекта загружается собранный пакет. Перед подключением выполните `npm run validate:opencode`. Интерфейс Desktop подключается отдельно, как описано на странице [OpenCode](opencode.md). Если пакет скопирован в другой проект, после сборки обновите и эту копию.
- **Antigravity.** Пакет лежит в `plugin-antigravity/`. Перед подключением выполните `npm run validate:antigravity`. Если пакет подключён симлинком, пересборка обновляет файлы плагина на месте.

## Проверки

```bash
npm run check
```

`check` сначала проверяет типы в четырёх конфигурациях:
- с Node — для CLI и серверных адаптеров;
- в окружении мода Claude Code без Node — по типам `types/claude-code/`;
- для GUI OpenCode — с Solid и DOM;
- для клиентского MCP App UI Antigravity.

Затем идут тесты (vitest) и сборка всех пакетов, включая визуальную часть OpenCode и MCP App Antigravity.

Валидация пакетов:

```bash
npm run validate
npm run validate:codex
npm run validate:opencode
npm run validate:antigravity
```

| Команда | Что проверяет |
|---|---|
| `validate` | плагин Claude Code |
| `validate:codex` | структуру пакета Codex и пути его hooks и skills |
| `validate:opencode` | серверную и визуальную части OpenCode, вспомогательный пакет интерфейса, CLI и skills |
| `validate:antigravity` | манифест, hooks, CLI, MCP-сервер, самодостаточный HTML MCP App и skills Antigravity |

Валидатор проверяет структуру и пути, но не заменяет загрузку плагина клиентом. После установки живую доставку событий Codex и Antigravity проверяют через `collection`, а анализ Codex, OpenCode и Antigravity — через `analysis status` и панели.

## Тесты и evals

Eval-кейсы Claude Code лежат в `plugin/evals/`:

- ловушка записывается и привязывается к путям;
- решение становится ADR;
- личное и временное не записывается;
- секрет не попадает в файлы.

Прогоны тратят лимиты вашей подписки, а `claude` должен быть авторизован. Skills вызывают CLI через Bash, поэтому Bash нужно разрешить:

```bash
claude plugin eval plugin --allow-tools Bash
```

Evals не покрывают фоновый анализ мода: прогоны идут в `claude -p`, а анализ запускается по таймеру после простоя. Его проверяют вживую через `/archivist log` и `/archivist stats`.

Что покрывают тесты адаптеров:

- **Codex:** нормализацию событий, исключение содержимого, дедупликацию, изоляцию представлений, очередь и вызов анализа. Формат payload может различаться между клиентами, поэтому живую установку и реальные payload проверяют при подключении.
- **OpenCode:**
  - сбор и фильтрацию контекста;
  - очередь, отмену устаревшего анализа и бюджеты;
  - изоляцию проектов и представлений;
  - данные панели и защиту от применения изменившегося предложения.

  Отдельно проверены загрузка в OpenCode 2.2.5, полный цикл анализа с локальной тестовой моделью и отображение панели в Desktop.
- **Antigravity:**
  - безопасный сбор метаданных, дедупликацию и `injectSteps` на `SessionStart`;
  - изоляцию представлений;
  - разбор ответов `agy` CLI и очередь фонового анализа;
  - весь цикл API UI-панели, включая защиту по fingerprint;
  - собранный CLI.

## CI

`.github/workflows/ci.yml`:
- проверяет типы, гоняет тесты и сборку;
- проверяет, что собранные файлы в `plugin/`, `plugin-codex/`, `plugin-opencode/` и `plugin-antigravity/` актуальны;
- валидирует пакеты Codex, OpenCode и Antigravity, плагин Claude Code и его маркетплейс.

## Структура

```
src/core/                 модель данных, журнал, валидация, рендер, учёт памяти агента — общий TS для всех платформ
src/analyzer/             сигналы, дайджест, промпты, разбор ответа модели, пайплайн, отчёт
src/adapters/claude/mod/register.ts
                          мод Claude Code: события → журнал хода → анализ → отчёт
src/adapters/codex/       hooks Codex, сбор событий, очередь и анализ через Codex CLI
src/adapters/opencode/    плагин V2: события, контекст, анализ, данные панели и GUI
src/adapters/antigravity/ hooks Antigravity, реестр проектов, очередь и анализ через agy CLI,
                          MCP App сервер и UI
src/cli/                  CLI на Node
plugin/                   пакет Claude Code (манифест, hooks.json, register.js, bin/, skills/)
plugin-codex/             пакет Codex (манифест, hooks.json, bin/, skills/)
plugin-opencode/          пакет OpenCode 2.2.5 (package.json, index.js, bin/, skills/, ui/)
plugin-antigravity/       пакет Antigravity (plugin.json, mcp_config.json, hooks.json, rules/,
                          bin/, ui/, skills/)
.claude-plugin/marketplace.json   каталог маркетплейса Claude Code
.agents/plugins/marketplace.json  каталог маркетплейса Codex
scripts/                  сборка и валидаторы пакетов
test/                     тесты vitest, включая проверку документации
types/claude-code/        типы среды мода Claude Code
docs/                     документация на трёх языках и внутренние заметки
spikes/                   код исследований этапа 0
```

## Ограничения среды мода Claude Code

Они важны при правках `register.ts`:

- в моде нет Node, весь ввод-вывод идёт через `$`;
- `$` можно передавать только функциям верхнего уровня этого файла;
- имя события в `on()` должно быть литералом;
- имена команд мода не получают префикс плагина;
- при перезагрузке мода сбрасываются таймеры.

Подробнее о среде мода — в [docs/spikes.md](../spikes.md).

## Документация и переводы

- Документация лежит в `docs/ru/`, `docs/en/` и `docs/zh-CN/`, витрина — в `README.md`, `README.en.md` и `README.zh-CN.md`. Русский текст — исходник, английский и китайский — переводы.
- Правка документации меняет все три языка в одном PR. `npm test` проверяет ссылки и якоря, одинаковый набор страниц и одинаковую структуру заголовков в переводах.
- Код, команды, пути, ключи и JSON во всех языках совпадают байт в байт.
- Интерфейсы панелей пока только на русском. В английском и китайском текстах надпись цитируется по-русски, а перевод даётся в скобках.
- Китайский текст пишется упрощёнными иероглифами. Между иероглифами и латиницей ставится пробел, в тексте используется полноширинная пунктуация. В ASCII-схемах иероглифы стоят только справа от рамок, потому что двойная ширина ломает выравнивание.

Глоссарий:

| Русский | English | 简体中文 |
|---|---|---|
| запись | entry | 条目 |
| журнал | ledger | 账本 |
| команда | command | 命令 |
| ловушка | gotcha | 陷阱 |
| решение | decision | 决策 |
| процедура | procedure | 流程 |
| предложение | proposal | 提议 |
| очередь ревью | review queue | 审核队列 |
| фоновый анализ | background analysis | 后台分析 |
| дайджест | digest | 摘要 |
| представления | views | 视图 |
| правила | rules | 规则 |
| навык | skill | 技能 |
| вывести из правил | deprecate | 弃用 |
| доказательство | evidence | 证据 |
| устаревшая (stale) | stale | 失效 |
| внешняя память | external memory | 外部记忆 |
| согласие | consent | 同意 |
| метка | mark | 标记 |
| порция | batch | 批次 |
| база знаний | knowledge base | 知识库 |
| панель | panel | 面板 |
| сбор событий | event collection | 事件采集 |
| секрет | secret | 敏感信息 |

## Внутренние заметки

Эти файлы описывают историю разработки, а не использование. Они только на русском:

- [PLAN.md](../../PLAN.md) — исследование готовых решений и план реализации;
- [docs/spikes.md](../spikes.md) — устройство среды мода Claude Code;
- [docs/codex-plan.md](../codex-plan.md) — план адаптера Codex;
- [docs/superpowers/](../superpowers/) — спецификации и планы отдельных этапов;
- [CHANGELOG.md](../../CHANGELOG.md) — история версий.

---

[← Вся документация](README.md)

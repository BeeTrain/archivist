# Участие в разработке · Contributing · 参与贡献

[Русский](#русский) · [English](#english) · [简体中文](#简体中文)

## Русский

Спасибо, что хотите помочь Archivist.

### Сообщить о проблеме

Откройте [issue](https://github.com/BeeTrain/archivist/issues/new/choose) по форме и укажите в нём:
- платформу: Claude Code, Codex, OpenCode или Antigravity;
- версию Archivist;
- вывод `archivist doctor`.

Перед отправкой уберите промпты, личные пути и секреты. Не прикладывайте отчёты из `.archivist/.local/`: в них цитируются промпты.

Об уязвимостях сообщайте не через issue, а так, как описано в [SECURITY.md](SECURITY.md).

### Предложить изменение

1. Для крупного изменения сначала откройте issue: так проще договориться о подходе.
2. Подготовьте рабочую копию: `npm ci`.
3. Перед PR выполните `npm run check` и валидаторы затронутых пакетов: `npm run validate`, `npm run validate:codex`, `npm run validate:opencode`, `npm run validate:antigravity`.
4. Коммитьте собранные файлы в `plugin*/` вместе с исходниками: CI проверяет, что они актуальны.
5. Пишите сообщения коммитов на английском.
6. Не пишите в тестах строки, похожие на настоящие токены (`ghp_…`, `sk-ant-…`), одним литералом: GitHub push protection заблокирует push. Собирайте их из частей во время выполнения теста.
7. Правка документации меняет все три языка: `docs/ru/`, `docs/en/`, `docs/zh-CN/` и три README. Русский текст — исходник.

Сборка, тесты и устройство репозитория описаны в [docs/ru/development.md](docs/ru/development.md).

## English

Thank you for helping Archivist.

### Reporting a problem

Open an [issue](https://github.com/BeeTrain/archivist/issues/new/choose) using the form, and include:
- the platform: Claude Code, Codex, OpenCode or Antigravity;
- the Archivist version;
- the output of `archivist doctor`.

Before you submit, remove prompts, personal paths and secrets. Do not attach reports from `.archivist/.local/`: they quote your prompts.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md), not in an issue.

### Proposing a change

1. For a large change, open an issue first: that makes it easier to agree on the approach.
2. Set up the working copy: `npm ci`.
3. Before opening a PR, run `npm run check` and the validators of the packages you touched: `npm run validate`, `npm run validate:codex`, `npm run validate:opencode`, `npm run validate:antigravity`.
4. Commit the built files in `plugin*/` together with the sources: CI checks that they are up to date.
5. Write commit messages in English.
6. Do not write strings that look like real tokens (`ghp_…`, `sk-ant-…`) as a single literal in tests: GitHub push protection will block the push. Build them from parts at run time.
7. A documentation change updates all three languages: `docs/ru/`, `docs/en/`, `docs/zh-CN/` and the three READMEs. The Russian text is the source.

Building, testing and the repository layout are described in [docs/en/development.md](docs/en/development.md).

## 简体中文

感谢你愿意帮助 Archivist。

### 报告问题

请通过表单提交 [issue](https://github.com/BeeTrain/archivist/issues/new/choose)，并写明：
- 平台：Claude Code、Codex、OpenCode 或 Antigravity；
- Archivist 版本；
- `archivist doctor` 的输出。

提交前请删除提示词、个人路径和敏感信息。不要附上 `.archivist/.local/` 中的报告：其中会引用你的提示词。

安全漏洞请按 [SECURITY.md](SECURITY.md) 中的方式报告，不要提交 issue。

### 提交修改

1. 较大的修改请先开 issue，便于事先商定方案。
2. 准备工作副本：`npm ci`。
3. 提交 PR 前运行 `npm run check`，以及所涉及包的校验器：`npm run validate`、`npm run validate:codex`、`npm run validate:opencode`、`npm run validate:antigravity`。
4. 将 `plugin*/` 中的构建产物与源码一起提交：CI 会检查它们是否为最新。
5. 提交信息用英文书写。
6. 不要在测试中把形似真实令牌的字符串（`ghp_…`、`sk-ant-…`）写成一个完整的字面量：GitHub push protection 会阻止推送。请在测试运行时用几段拼出来。
7. 修改文档时需同时更新三种语言：`docs/ru/`、`docs/en/`、`docs/zh-CN/` 以及三个 README。俄语文本为源文本。

构建、测试和仓库结构见 [docs/zh-CN/development.md](docs/zh-CN/development.md)。

# Безопасность · Security · 安全

[Русский](#русский) · [English](#english) · [简体中文](#简体中文)

## Русский

### Поддерживаемые версии

Исправления выходят только для последней версии Archivist. Прежде чем сообщать о проблеме, проверьте её на последней версии.

### Как сообщить об уязвимости

Не публикуйте детали в открытом issue. Отправьте приватный отчёт через GitHub: вкладка **Security** → **Report a vulnerability** ([форма](https://github.com/BeeTrain/archivist/security/advisories/new)). Если форма недоступна, откройте issue без деталей и попросите связаться с вами.

### Что считается уязвимостью

- Утечка секретов в журнал, правила, ADR, skills, в модель или во внешнюю память; утечка текста промптов в журнал, правила, ADR или skills.
- Чтение или запись файлов за пределами проекта и каталогов, которые описаны в документации.
- Выполнение команд или кода через hooks, CLI или панели без действия пользователя.
- Выдача агенту текста записей для переноса в память без согласия пользователя, то есть пока согласие не «да».

Archivist маскирует секреты по шаблонам. Это защита от случайности, а не гарантия: короткий секрет без характерного слова может пройти. Сообщайте об утечке приватно при любом формате секрета. В примере используйте вымышленное значение.

## English

### Supported versions

Fixes are released only for the latest Archivist version. Before reporting a problem, check that it still occurs on the latest version.

### Reporting a vulnerability

Do not publish details in a public issue. Send a private report through GitHub: the **Security** tab → **Report a vulnerability** ([form](https://github.com/BeeTrain/archivist/security/advisories/new)). If the form is unavailable, open an issue without details and ask to be contacted.

### What counts as a vulnerability

- Secrets leaking into the ledger, rules, ADRs, skills, the model or external memory; prompt text leaking into the ledger, rules, ADRs or skills.
- Reading or writing files outside the project and the directories described in the documentation.
- Running commands or code through hooks, the CLI or panels without user action.
- Handing entry text to the agent for carrying to memory without the user's consent, that is, while the consent is not yes.

Archivist masks secrets by pattern. This guards against accidents and is not a guarantee: a short secret without a telltale word can slip through. Report secret leaks privately, regardless of the secret's format. Use a placeholder value in examples.

## 简体中文

### 支持的版本

仅为 Archivist 的最新版本发布修复。报告问题前，请先确认它在最新版本中仍然存在。

### 如何报告漏洞

不要在公开 issue 中发布细节。请通过 GitHub 提交私密报告：**Security** 选项卡 → **Report a vulnerability**（[表单](https://github.com/BeeTrain/archivist/security/advisories/new)）。如果表单不可用，请提交一个不含细节的 issue，并请求与你联系。

### 哪些属于漏洞

- 敏感信息泄露到账本、规则、ADR、skills、模型或外部记忆中；提示词文本泄露到账本、规则、ADR 或 skills 中。
- 读写项目以及文档所述目录之外的文件。
- 未经用户操作，通过 hooks、CLI 或面板执行命令或代码。
- 未经用户同意（即同意状态不是“是”）就把条目文本交给智能体写入记忆。

Archivist 按模式遮盖敏感信息。这只能防止意外，并非保证：不带特征词的较短敏感信息可能漏过。敏感信息泄露应通过私密渠道报告，无论其格式如何。示例中请使用虚构值。

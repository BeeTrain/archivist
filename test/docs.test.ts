import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Triple = [string, string, string];

interface Heading {
  level: number;
  title: string;
}

interface Target {
  file: string;
  anchor: string;
}

const root = fileURLToPath(new URL("..", import.meta.url));
const LANGUAGES = ["ru", "en", "zh-CN"] as const;
const REPO_FILE = "https://github.com/BeeTrain/archivist/blob/main/";
const CODE = new Set(["bash", "sh", "json", "jsonc"]);

const read = (file: string): string => readFileSync(join(root, file), "utf8");

const docPages = (lang: string): string[] =>
  readdirSync(join(root, "docs", lang))
    .filter((name) => name.endsWith(".md"))
    .sort();

const prose = (text: string): string[] => {
  let fenced = false;
  return text.split("\n").filter((line) => {
    const fence = /^\s*(```|~~~)/.test(line);
    if (fence) fenced = !fenced;
    return !fence && !fenced;
  });
};

const headings = (text: string): Heading[] =>
  prose(text).flatMap((line) => {
    const [, hashes, title] = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line) ?? [];
    return hashes && title ? [{ level: hashes.length, title }] : [];
  });

const slug = (title: string): string =>
  title
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");

const anchors = (text: string): Set<string> => {
  const occurrences = new Map<string, number>();
  for (const { title } of headings(text)) {
    const base = slug(title);
    let anchor = base;
    while (occurrences.has(anchor)) {
      const count = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, count);
      anchor = `${base}-${count}`;
    }
    occurrences.set(anchor, 0);
  }
  return new Set(occurrences.keys());
};

const links = (text: string): string[] =>
  prose(text).flatMap((line) =>
    [...line.replace(/`[^`]*`/g, "").matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].flatMap(([, href]) => (href ? [href] : [])),
  );

const resolveLink = (from: string, href: string): Target | undefined => {
  const inRepo = href.startsWith(REPO_FILE);
  if (!inRepo && /^[a-z][\w+.-]*:/i.test(href)) return undefined;
  const [path = "", anchor = ""] = (inRepo ? href.slice(REPO_FILE.length) : href).split("#");
  const file = path ? join(inRepo ? "" : dirname(from), decodeURIComponent(path)) : from;
  return { file, anchor: decodeURIComponent(anchor) };
};

const codeBlocks = (text: string): string[] => {
  const blocks: string[] = [];
  let open: { lang: string; lines: string[] } | undefined;
  for (const line of text.split("\n")) {
    const fence = /^\s*```\s*([\w-]*)/.exec(line);
    if (!fence) {
      open?.lines.push(line.trim());
      continue;
    }
    if (open) {
      if (CODE.has(open.lang)) blocks.push(open.lines.join("\n"));
      open = undefined;
    } else open = { lang: fence[1] ?? "", lines: [] };
  }
  return blocks;
};

const PAGES = [
  "README.md",
  "README.en.md",
  "README.zh-CN.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  ".github/pull_request_template.md",
  "docs/codex.md",
  "docs/memory.md",
  "plugin-opencode/README.md",
  "plugin-antigravity/README.md",
  ...LANGUAGES.flatMap((lang) => docPages(lang).map((name) => `docs/${lang}/${name}`)),
];

const TRIPLES: Triple[] = [
  ["README.md", "README.en.md", "README.zh-CN.md"],
  ...docPages("ru").map((name): Triple => [`docs/ru/${name}`, `docs/en/${name}`, `docs/zh-CN/${name}`]),
];

describe("documentation", () => {
  it.each([
    ["docs/codex.md", ["что-подключается", "панель-рядом-с-чатом", "подключение", "cli", "фоновый-анализ", "данные-и-приватность", "проверки-и-ограничения"]],
    ["docs/memory.md", ["принцип-журнал--истина-память--проекция", "openviking", "mem0", "другие-системы-памяти", "настройки-и-команды", "что-дальше"]],
  ] as const)("keeps published anchors in %s", (file, published) => {
    const available = anchors(read(file));
    expect(published.filter((anchor) => !available.has(anchor))).toEqual([]);
  });

  it("has the same pages in every language", () => {
    for (const lang of LANGUAGES) expect(docPages(lang)).toEqual(docPages("ru"));
  });

  it("lists every page in each language's index", () => {
    for (const lang of LANGUAGES) {
      const index = `docs/${lang}/README.md`;
      const linked = new Set(links(read(index)).map((href) => resolveLink(index, href)?.file));
      const pages = docPages(lang).map((name) => `docs/${lang}/${name}`);
      expect(pages.filter((page) => page !== index && !linked.has(page))).toEqual([]);
    }
  });

  it("links only to files and headings that exist", () => {
    const broken = PAGES.flatMap((page) =>
      links(read(page)).flatMap((href) => {
        const target = resolveLink(page, href);
        if (!target) return [];
        if (!existsSync(join(root, target.file))) return [`${page} → ${href}`];
        const anchorMissing = target.anchor !== "" && target.file.endsWith(".md") && !anchors(read(target.file)).has(target.anchor);
        return anchorMissing ? [`${page} → ${href}`] : [];
      }),
    );
    expect(broken).toEqual([]);
  });

  it.each(TRIPLES)("%s links to its translations", (...files) => {
    for (const file of files) {
      const linked = new Set(links(read(file)).map((href) => resolveLink(file, href)?.file));
      expect(files.filter((other) => other !== file && !linked.has(other))).toEqual([]);
    }
  });

  it.each(TRIPLES)("%s keeps the same headings in every language", (ru, en, zh) => {
    const outline = (file: string): number[] =>
      headings(read(file))
        .filter(({ level }) => level <= 3)
        .map(({ level }) => level);
    expect(outline(en)).toEqual(outline(ru));
    expect(outline(zh)).toEqual(outline(ru));
  });

  it.each(TRIPLES)("%s keeps commands and JSON identical in every language", (ru, en, zh) => {
    expect(codeBlocks(read(en))).toEqual(codeBlocks(read(ru)));
    expect(codeBlocks(read(zh))).toEqual(codeBlocks(read(ru)));
  });
});

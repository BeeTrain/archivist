import { type Io } from "./io.js";
import { isExcluded } from "./privacy.js";

const ROOT_DOCS = ["README.md", "AGENTS.md", "CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];
const MAX_FILE_CHARS = 50_000;
const MAX_LINKED_DOCS = 24;
const GUIDE_LINK = /\]\((?:\.\/)?(docs\/(?:[\p{L}\p{N}][\p{L}\p{N}_.-]*\/)?[\p{L}\p{N}][\p{L}\p{N}_.-]*\.md)(?:#[^\s)]*)?\)/gu;

export async function readProjectDocs(io: Io, excluded: string[]): Promise<string[]> {
  const docs = new Map<string, string>();
  const read = async (path: string) => {
    const text = await io.read(path);
    if (text) docs.set(path, text.slice(0, MAX_FILE_CHARS));
  };
  for (const path of ROOT_DOCS) {
    if (!isExcluded(path, excluded)) await read(path);
  }

  const readme = docs.get("README.md") ?? "";
  const links = [...new Set([...readme.matchAll(GUIDE_LINK)].map((match) => match[1]!))]
    .filter((path) => !isExcluded(path, excluded))
    .slice(0, MAX_LINKED_DOCS);
  if (!links.length || !(await io.list("", "dir")).includes("docs")) return [...docs.values()];

  const subdirectories = new Set(await io.list("docs", "dir"));
  const checked = new Map<string, Set<string>>();
  for (const path of links) {
    const name = path.split("/").at(-1)!;
    const directory = path.slice(0, -(name.length + 1));
    if (directory !== "docs" && !subdirectories.has(directory.slice("docs/".length))) continue;
    let files = checked.get(directory);
    if (!files) {
      files = new Set(await io.list(directory, "file"));
      checked.set(directory, files);
    }
    if (files.has(name)) await read(path);
  }
  return [...docs.values()];
}

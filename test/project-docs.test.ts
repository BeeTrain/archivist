import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { nodeIo } from "../src/cli/node-io.js";
import { DEFAULT_CONFIG } from "../src/core/config.js";
import { DOCS_LIMITS, PROJECT_DOCS, SKIPPED_DOC_DIRS, readProjectDocs } from "../src/core/docs.js";
import type { Io } from "../src/core/io.js";
import { memoryIo } from "./helpers.js";

const excluded = DEFAULT_CONFIG.privacy.excludePaths;

const watched = (files: Record<string, string>) => {
  const io = memoryIo(files);
  const listed: string[] = [];
  const read: string[] = [];
  const watchedIo: Io = {
    ...io,
    async list(dir, kind) {
      if (!dir && kind === "dir") return io.list(dir, kind);
      throw new Error(`listed ${dir} by bare name`);
    },
    async entries(dir) {
      listed.push(dir);
      return io.entries(dir);
    },
    async read(path) {
      read.push(path);
      return io.read(path);
    },
  };
  return { io: watchedIo, listed, read };
};

const numbered = (i: number): string => String(i).padStart(4, "0");

describe("project docs read for dedupe", () => {
  it("reads the root docs the agents get, in a fixed order", async () => {
    expect(PROJECT_DOCS).toEqual(["CLAUDE.md", ".claude/CLAUDE.md", "AGENTS.md", "GEMINI.md", "README.md", "CLAUDE.local.md"]);
    const io = memoryIo({ "README.md": "readme", "AGENTS.md": "agents", "GEMINI.md": "gemini", "CLAUDE.local.md": "local", "NOTES.md": "notes" });
    expect(await readProjectDocs(io, excluded)).toEqual(["agents", "gemini", "readme", "local"]);
  });

  it("adds the Markdown under docs/, shallow pages first and each folder in name order", async () => {
    const io = memoryIo({
      "README.md": "readme",
      "docs/zeta.md": "zeta",
      "docs/alpha.md": "alpha",
      "docs/guide/setup.md": "setup",
      "docs/guide/deep/one/two/three.md": "deep",
      "docs/notes.txt": "not markdown",
      "docs/diagram.png": "binary",
      "docs/UPPER.MD": "upper",
      "docs/page.markdown": "long suffix",
      "src/docs/inner.md": "not the docs folder",
    });
    expect(await readProjectDocs(io, excluded)).toEqual(["readme", "upper", "alpha", "long suffix", "zeta", "setup", "deep"]);
  });

  it("lists folders only, a dotted folder name included, and never a file", async () => {
    const { io, listed } = watched({
      "docs/a.md": "a",
      "docs/logo.png": "png",
      "docs/api.v2/ref.md": "ref",
      "docs/img/shot.png": "png",
      "docs/notes.txt": "txt",
    });
    expect(await readProjectDocs(io, excluded)).toEqual(["a", "ref"]);
    expect(listed).toEqual(["docs", "docs/api.v2", "docs/img"]);
  });

  it("leaves out what privacy.excludePaths names, without listing an excluded folder", async () => {
    const { io, listed } = watched({
      "AGENTS.md": "agents",
      "docs/public.md": "public",
      "docs/secrets/keys.md": "secret",
      "docs/internal/plan.md": "internal",
      "docs/.env.md": "dotenv",
    });
    expect(await readProjectDocs(io, [...excluded, "docs/internal/**", "AGENTS.md"])).toEqual(["public"]);
    expect(listed).toEqual(["docs"]);
  });

  it("keeps a nested page that a glob for the files of docs/ itself does not name", async () => {
    const io = memoryIo({ "docs/top.md": "top", "docs/guide/setup.md": "setup" });
    expect(await readProjectDocs(io, ["docs/*"])).toEqual(["setup"]);
    expect(await readProjectDocs(io, ["docs/**"])).toEqual([]);
  });

  it("skips hidden folders and files under docs/", async () => {
    const io = memoryIo({ "docs/.vitepress/cache/page.md": "cache", "docs/.draft.md": "draft", "docs/page.md": "page" });
    expect(await readProjectDocs(io, excluded)).toEqual(["page"]);
  });

  it("skips dependency and build folders at any depth, so their READMEs take nothing from the cap", async () => {
    expect(SKIPPED_DOC_DIRS).toEqual(["node_modules", "vendor", "build", "_build", "dist", "_site"]);
    const vendored = "z".repeat(DOCS_LIMITS.fileChars - 1);
    const files: Record<string, string> = { "docs/zz-guide.md": "guide", "docs/site/zz-page.md": "page", "docs/site/Node_Modules/pkg/README.md": vendored };
    for (const dir of SKIPPED_DOC_DIRS) {
      files[`docs/${dir}/pkg/README.md`] = vendored;
      files[`docs/site/${dir}/pkg/README.md`] = vendored;
    }
    const { io, listed } = watched(files);
    expect(await readProjectDocs(io, excluded)).toEqual(["guide", "page"]);
    expect(listed).toEqual(["docs", "docs/site"]);
  });

  it("does not descend without end", async () => {
    const deep = `docs/${Array.from({ length: 12 }, (_, i) => `d${i}`).join("/")}/far.md`;
    const io = memoryIo({ [deep]: "far", "docs/near.md": "near" });
    expect(await readProjectDocs(io, excluded)).toEqual(["near"]);
  });

  it("skips a file under docs/ that is too large, and cuts a root doc to the same size", async () => {
    const big = "x".repeat(DOCS_LIMITS.fileChars + 1);
    const io = memoryIo({ "README.md": big, "docs/generated.md": big, "docs/small.md": "small" });
    const docs = await readProjectDocs(io, excluded);
    expect(docs.map((d) => d.length)).toEqual([DOCS_LIMITS.fileChars, 5]);
  });

  it("stops reading at the first file that would pass the total cap", async () => {
    const part = "y".repeat(DOCS_LIMITS.fileChars - 1);
    const files: Record<string, string> = { "README.md": part };
    for (let i = 0; i < 10; i++) files[`docs/part-${i}.md`] = part;
    const { io, read } = watched(files);
    const docs = await readProjectDocs(io, excluded);
    const kept = Math.floor(DOCS_LIMITS.totalChars / part.length);
    expect(docs).toHaveLength(kept);
    expect(docs.reduce((sum, d) => sum + d.length, 0)).toBeLessThanOrEqual(DOCS_LIMITS.totalChars);
    expect(read.filter((p) => p.startsWith("docs/"))).toEqual(Array.from({ length: kept }, (_, i) => `docs/part-${i}.md`));
  });

  it("counts root documents toward the total cap", async () => {
    const body = "x".repeat(DOCS_LIMITS.fileChars);
    const io = memoryIo(Object.fromEntries(PROJECT_DOCS.map((path) => [path, body])));
    const docs = await readProjectDocs(io, excluded);
    expect(docs.reduce((sum, doc) => sum + doc.length, 0)).toBeLessThanOrEqual(DOCS_LIMITS.totalChars);
  });

  it("lists at most a fixed number of folders in one call", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < DOCS_LIMITS.listings + 50; i++) files[`docs/d${numbered(i)}/page.md`] = `page ${i}`;
    const { io, listed } = watched(files);
    const docs = await readProjectDocs(io, excluded);
    expect(listed).toHaveLength(DOCS_LIMITS.listings);
    expect(docs).toHaveLength(DOCS_LIMITS.listings - 1);
  });

  it("reads at most a fixed number of files in one call", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < DOCS_LIMITS.reads + 50; i++) files[`docs/p${numbered(i)}.md`] = `page ${i}`;
    const { io, read } = watched(files);
    const docs = await readProjectDocs(io, excluded);
    expect(read.filter((p) => p.startsWith("docs/"))).toHaveLength(DOCS_LIMITS.reads);
    expect(docs).toHaveLength(DOCS_LIMITS.reads);
  });

  it("goes on when the host refuses to list a folder or read a file", async () => {
    const io = memoryIo({ "README.md": "readme", "docs/huge.md": "huge", "docs/locked/page.md": "locked", "docs/ok.md": "ok" });
    const refusing: Io = {
      ...io,
      async read(path) {
        if (path === "README.md" || path === "docs/huge.md") throw new Error("over 4 MiB");
        return io.read(path);
      },
      async entries(dir) {
        if (dir === "docs/locked") throw new Error("EACCES");
        return io.entries(dir);
      },
    };
    expect(await readProjectDocs(refusing, excluded)).toEqual(["ok"]);
  });

  it("reads nothing when there are no docs, or docs is a file", async () => {
    expect(await readProjectDocs(memoryIo(), excluded)).toEqual([]);
    expect(await readProjectDocs(memoryIo({ docs: "a file" }), excluded)).toEqual([]);
  });

  it("tells folders from files on disk, follows no folder link, and lists no file", async () => {
    const root = await mkdtemp(join(tmpdir(), "archivist-docs-"));
    try {
      const put = async (path: string, text: string) => {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
      };
      await put("docs/a.md", "a");
      await put("docs/sub/b.md", "b");
      await put("docs/shot.png", "png");
      await symlink(join(root, "docs/sub"), join(root, "docs/loop"));
      await put("other/hidden.md", "linked text");
      await symlink(join(root, "other/hidden.md"), join(root, "docs/link.md"));
      const io = nodeIo(root);
      const kinds = (await io.entries("docs")).sort((x, y) => x.name.localeCompare(y.name));
      expect(kinds).toEqual([
        { name: "a.md", dir: false },
        { name: "shot.png", dir: false },
        { name: "sub", dir: true },
      ]);
      expect(await io.entries("docs/a.md")).toEqual([]);
      expect(await io.entries("missing")).toEqual([]);
      expect(await readProjectDocs(io, excluded)).toEqual(["a", "b"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("ignores an entire docs directory that is a symbolic link", async () => {
    const root = await mkdtemp(join(tmpdir(), "archivist-docs-link-"));
    try {
      await mkdir(join(root, "other"));
      await writeFile(join(root, "other/private.md"), "private");
      await symlink(join(root, "other"), join(root, "docs"));
      expect(await readProjectDocs(nodeIo(root), excluded)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

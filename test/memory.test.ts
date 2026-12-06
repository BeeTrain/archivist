import { describe, expect, it } from "vitest";
import { projectId, renderItem } from "../src/core/memory.js";
import { entry } from "./helpers.js";

const project = "github.com/beetrain/archivist";
const ts = "2026-10-23T10:00:00.000Z";

const gotcha = entry({
  id: "gk-1",
  type: "gotcha",
  title: "Mod code has no Node types",
  content: "Typecheck it with `tsc -p tsconfig.mod.json`",
  rationale: "the mods runtime has no Node",
  scope: { paths: ["src/adapters/**"] },
  created: ts,
  updated: ts,
});
describe("projectId", () => {
  it.each([
    ["git@github.com:BeeTrain/archivist.git", "github.com/beetrain/archivist"],
    ["https://github.com/BeeTrain/archivist.git", "github.com/beetrain/archivist"],
    ["ssh://git@git.example.com:2222/team/app", "git.example.com/team/app"],
    ["https://user:s3cret@gitlab.example.com:8443/group/sub/repo.git", "gitlab.example.com/group/sub/repo"],
  ])("names %s as %s", (remote, id) => {
    expect(projectId(remote, "/work/x")).toBe(id);
  });

  it("falls back to the folder name without a remote", () => {
    expect(projectId(undefined, "/Users/me/My Project")).toBe("local/my-project");
  });
});

describe("an item in memory", () => {
  it("states the fact on its own and signs it with project, id and last change", () => {
    expect(renderItem(gotcha, project)).toBe(
      [
        "# Mod code has no Node types",
        "",
        "Gotcha: Typecheck it with `tsc -p tsconfig.mod.json`",
        "Why: the mods runtime has no Node",
        "Where: src/adapters/**",
        "",
        "Project: github.com/beetrain/archivist · Archivist gk-1 · updated 2026-10-23T10:00:00.000Z",
        "",
      ].join("\n"),
    );
  });

  it("keeps a procedure's steps on their own lines and a decision's ADR number", () => {
    const procedure = entry({ id: "proc-1", type: "procedure", title: "Release", content: "1. npm run check\n2. npm version minor", created: ts, updated: ts });
    const decision = entry({ id: "dec-1", type: "decision", title: "Docs in Russian", content: "Write user docs in Russian.", adr: 7, created: ts, updated: ts });
    expect(renderItem(procedure, project)).toContain("Procedure:\n1. npm run check\n2. npm version minor\n");
    expect(renderItem(decision, project)).toContain("Project: github.com/beetrain/archivist · Archivist dec-1 · ADR-0007 · updated 2026-10-23T10:00:00.000Z");
  });
});

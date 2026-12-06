import type { Entry, EntryType } from "./types.js";

const segment = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");

const localProject = (path: string): string => `local/${segment(path.replace(/\.git$/, "").split("/").filter(Boolean).at(-1) ?? "project") || "project"}`;

const hostAndPath = (remote: string): [string, string] | undefined => {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(remote)) {
    const url = new URL(remote);
    return url.hostname ? [url.hostname, url.pathname] : undefined;
  }
  const scp = remote.match(/^(?:[^@/]+@)?([^:/]+):(.+)$/);
  return scp ? [scp[1]!, scp[2]!] : undefined;
};

export const projectId = (remote: string | undefined, root: string): string => {
  const url = remote?.trim();
  const parts = url ? hostAndPath(url) : undefined;
  if (!parts) return localProject(url || root);
  const [host, path] = parts;
  return [host, ...path.replace(/\.git$/, "").split("/")]
    .map(segment)
    .filter(Boolean)
    .join("/");
};

const TYPE_LABEL: Record<EntryType, string> = { command: "Command", gotcha: "Gotcha", decision: "Decision", procedure: "Procedure" };

const signatureLine = (e: Entry, project: string): string =>
  [`Project: ${project}`, `Archivist ${e.id}`, ...(e.adr ? [`ADR-${String(e.adr).padStart(4, "0")}`] : []), `updated ${e.updated}`].join(" · ");

export const renderItem = (e: Entry, project: string): string => {
  const label = TYPE_LABEL[e.type];
  return [
    `# ${e.title}`,
    "",
    e.content.includes("\n") ? `${label}:\n${e.content}` : `${label}: ${e.content}`,
    ...(e.rationale ? [`Why: ${e.rationale}`] : []),
    ...(e.scope?.paths.length ? [`Where: ${e.scope.paths.join(", ")}`] : []),
    "",
    signatureLine(e, project),
    "",
  ].join("\n");
};

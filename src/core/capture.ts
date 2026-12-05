import { isExcluded, redact } from "./privacy.js";
import { relPath } from "./io.js";

export const mentionsExcluded = (line: string, excluded: string[], root: string): boolean => {
  const excludedPath = (value: string): boolean => {
    const path = (root ? relPath(root, value) : value).replace(/^\.\//, "").replace(/[:.!?]+$/, "");
    return Boolean(path && (isExcluded(path, excluded) || isExcluded(path + "/", excluded)));
  };
  if (!excluded.length || !line) return false;
  if (excludedPath(line.trim())) return true;
  for (const match of line.matchAll(/"([^"]+)"|'([^']+)'|\x60([^\x60]+)\x60/g)) {
    if (excludedPath(match[1] ?? match[2] ?? match[3] ?? "")) return true;
  }
  return line.split(/[\s\x60"'<>()[\]{},;=]+/).some(excludedPath);
};

export const safeText = (value: unknown, excluded: string[], root: string, max = 6000): string => {
  if (typeof value !== "string") return "";
  const lines = value.slice(0, 60000).split("\n").filter((line) => !mentionsExcluded(line, excluded, root));
  return redact(lines.join("\n")).text.slice(0, max);
};

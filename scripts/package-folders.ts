import { existsSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";

function workspaceFolders(root: string): readonly string[] {
  const manifest: unknown = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const patterns: unknown =
    typeof manifest === "object" && manifest !== null
      ? Reflect.get(manifest, "workspaces")
      : undefined;
  if (!Array.isArray(patterns)) return [];
  return patterns.flatMap((pattern: unknown) => {
    if (typeof pattern !== "string" || !pattern.endsWith("/*")) return [];
    const parent = pattern.slice(0, -2);
    if (!existsSync(join(root, parent))) return [];
    return readdirSync(join(root, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(parent, entry.name));
  });
}

export function dependencyFolders(root: string): readonly string[] {
  return [
    "node_modules",
    ...workspaceFolders(root).map((folder) => join(folder, "node_modules")),
  ].filter((folder) => existsSync(join(root, folder)));
}

export function linkDependencyFolders(root: string, tree: string): void {
  for (const folder of dependencyFolders(root)) {
    if (existsSync(join(tree, folder, ".."))) {
      symlinkSync(join(root, folder), join(tree, folder));
    }
  }
}

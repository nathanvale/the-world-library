import { readFileSync } from "node:fs";
import { posix } from "node:path";

const catalogIndexDataDirVariable = "WORLD_LIBRARY_DATA_DIR";
export const catalogIndexDataDirDefault = "/Volumes/CatalogIndex/elastic-data";

const volumesRoot = "/Volumes";
const mountLinePattern = /^.+? on (.+?) (?:type \S+ )?\(/;
const envLinePattern = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

type CatalogIndexVolumeVerdict =
  | {
      readonly kind: "mounted";
      readonly dataDir: string;
      readonly volume: string;
    }
  | { readonly kind: "off-volume"; readonly dataDir: string }
  | {
      readonly kind: "unmounted";
      readonly dataDir: string;
      readonly volume: string;
    };

type CatalogIndexVolumeHost = {
  readonly shellValue: string | undefined;
  readonly envFileText: string | undefined;
  readonly mountTableText: string;
};

function unquote(value: string): string {
  const trimmed = value.trim();
  const first = trimmed.at(0);
  if (
    trimmed.length >= 2 &&
    (first === '"' || first === "'") &&
    trimmed.at(-1) === first
  )
    return trimmed.slice(1, -1);
  return trimmed.replace(/\s+#.*$/, "");
}

export function readEnvFileValue(
  envFileText: string,
  variable: string,
): string | undefined {
  let found: string | undefined;
  for (const line of envFileText.split(/\r?\n/)) {
    const match = envLinePattern.exec(line.trim());
    if (match?.[1] === variable) found = unquote(match[2] ?? "");
  }
  return found;
}

export function effectiveCatalogIndexDataDir(
  shellValue: string | undefined,
  envFileText: string | undefined,
): string {
  if (shellValue !== undefined && shellValue !== "") return shellValue;
  const fileValue =
    envFileText === undefined
      ? undefined
      : readEnvFileValue(envFileText, catalogIndexDataDirVariable);
  if (fileValue !== undefined && fileValue !== "") return fileValue;
  return catalogIndexDataDirDefault;
}

export function readMountPoints(mountTableText: string): ReadonlySet<string> {
  const points = new Set<string>();
  for (const line of mountTableText.split("\n")) {
    const point = mountLinePattern.exec(line)?.[1];
    if (point !== undefined) points.add(point);
  }
  return points;
}

export function findVolume(dataDir: string): string | undefined {
  if (!dataDir.startsWith("/")) return undefined;
  const parts = posix.normalize(dataDir).split("/");
  const [, root, name] = parts;
  if (`/${root}` !== volumesRoot || name === undefined || name === "")
    return undefined;
  return `${volumesRoot}/${name}`;
}

export function judgeCatalogIndexVolume(
  dataDir: string,
  mountPoints: ReadonlySet<string>,
): CatalogIndexVolumeVerdict {
  const volume = findVolume(dataDir);
  if (volume === undefined) return { kind: "off-volume", dataDir };
  if (mountPoints.has(volume)) return { kind: "mounted", dataDir, volume };
  return { kind: "unmounted", dataDir, volume };
}

export function guardCatalogIndexVolume(
  host: CatalogIndexVolumeHost,
): CatalogIndexVolumeVerdict {
  return judgeCatalogIndexVolume(
    effectiveCatalogIndexDataDir(host.shellValue, host.envFileText),
    readMountPoints(host.mountTableText),
  );
}

export function refusalText(
  verdict: Extract<CatalogIndexVolumeVerdict, { kind: "unmounted" }>,
  taskName: string,
): string {
  return [
    `Refusing to run ${taskName}: the Catalog Index data dir ${verdict.dataDir} sits on ${verdict.volume}, which is not mounted.`,
    `Repair: mount ${verdict.volume}, or set ${catalogIndexDataDirVariable} in .env to a data dir on a mounted volume, then rerun mise run ${taskName}.`,
  ].join("\n");
}

function readOptionalText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (
      error instanceof Error &&
      Object.hasOwn(error, "code") &&
      Reflect.get(error, "code") === "ENOENT"
    )
      return undefined;
    throw error;
  }
}

const mountCommand =
  process.platform === "darwin" ? "/sbin/mount" : "/bin/mount";

function readMountTable(): string {
  const result = Bun.spawnSync([mountCommand], {
    env: { ...process.env },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0)
    throw new Error(
      `mount exited with ${String(result.exitCode)}: ${result.stderr.toString()}\nRepair: run ${mountCommand} by hand and fix the error it prints, then rerun.`,
    );
  return result.stdout.toString();
}

function runMain(argv: readonly string[]): number {
  const taskName = argv[0] ?? "index:start";
  const verdict = guardCatalogIndexVolume({
    shellValue: process.env[catalogIndexDataDirVariable],
    envFileText: readOptionalText(".env"),
    mountTableText: readMountTable(),
  });
  switch (verdict.kind) {
    case "mounted":
    case "off-volume":
      return 0;
    case "unmounted":
      process.stderr.write(`${refusalText(verdict, taskName)}\n`);
      return 1;
    default: {
      const unhandled: never = verdict;
      return unhandled;
    }
  }
}

if (import.meta.main) process.exitCode = runMain(process.argv.slice(2));

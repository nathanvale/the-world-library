import { afterEach, describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  catalogIndexDataDirDefault,
  effectiveCatalogIndexDataDir,
  findVolume,
  guardCatalogIndexVolume,
  judgeCatalogIndexVolume,
  readEnvFileValue,
  readMountPoints,
  refusalText,
} from "../scripts/catalog-index-volume.ts";
import { testFolder } from "./support/test-folder.ts";

const guardScript = resolve(
  import.meta.dir,
  "../scripts/catalog-index-volume.ts",
);
const missingVolume = "/Volumes/twl-7-missing-volume";
const offVolumeDataDir = "/srv/catalog/elastic-data";
const macMountTable = [
  "/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)",
  "/dev/disk5s1 on /Volumes/CatalogIndex (apfs, local, nodev, nosuid, journaled)",
  "/dev/disk6s2 on /Volumes/Library Data (exfat, local, nodev, nosuid)",
].join("\n");

const tempFolders: string[] = [];

afterEach(() => {
  while (tempFolders.length > 0) {
    const folder = tempFolders.pop();
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true });
  }
});

function newFolder(): string {
  const folder = testFolder("catalog-index-volume-");
  tempFolders.push(folder);
  return folder;
}

function seededNames(seed: number, count: number): string[] {
  const alphabet = "abcXYZ019 -_.";
  let state = seed;
  const names: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let name = "";
    const length = 1 + (index % 12);
    for (let position = 0; position < length; position += 1) {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      name += alphabet[state % alphabet.length];
    }
    names.push(
      name.trim() === "" || name === "." || name === ".." ? `v${name}` : name,
    );
  }
  return names;
}

describe("findVolume", () => {
  test("names the /Volumes entry a data dir sits on", () => {
    expect(findVolume("/Volumes/CatalogIndex/elastic-data")).toBe(
      "/Volumes/CatalogIndex",
    );
    expect(findVolume("/Volumes/CatalogIndex")).toBe("/Volumes/CatalogIndex");
    expect(findVolume("/Volumes/LibraryData/../CatalogIndex/data")).toBe(
      "/Volumes/CatalogIndex",
    );
  });

  test("names no volume for a data dir off /Volumes", () => {
    expect(findVolume(offVolumeDataDir)).toBeUndefined();
    expect(findVolume("/Volumes")).toBeUndefined();
    expect(findVolume("/Volumes/")).toBeUndefined();
    expect(findVolume("Volumes/CatalogIndex/data")).toBeUndefined();
    expect(findVolume("/VolumesExtra/CatalogIndex/data")).toBeUndefined();
  });

  test("generated volume names: the verdict follows the mount table alone", () => {
    for (const name of seededNames(7, 200)) {
      const volume = `/Volumes/${name}`;
      const dataDir = `${volume}/elastic-data`;
      expect(findVolume(dataDir)).toBe(volume);
      expect(judgeCatalogIndexVolume(dataDir, new Set([volume]))).toEqual({
        kind: "mounted",
        dataDir,
        volume,
      });
      expect(
        judgeCatalogIndexVolume(dataDir, new Set(["/", `${volume}x`])),
      ).toEqual({ kind: "unmounted", dataDir, volume });
    }
  });
});

describe("readMountPoints", () => {
  test("reads macOS and Linux mount lines, spaces included", () => {
    const linux =
      "sysfs on /sys type sysfs (rw,nosuid)\n/dev/sda1 on /mnt/a b type ext4 (rw)";
    expect([...readMountPoints(`${macMountTable}\n${linux}\n`)]).toEqual([
      "/",
      "/Volumes/CatalogIndex",
      "/Volumes/Library Data",
      "/sys",
      "/mnt/a b",
    ]);
  });
});

describe("effectiveCatalogIndexDataDir", () => {
  test("the shell value wins over .env, and .env over the default", () => {
    const envFile = "WORLD_LIBRARY_DATA_DIR=/Volumes/FromFile/data\n";
    expect(effectiveCatalogIndexDataDir("/Volumes/Shell/data", envFile)).toBe(
      "/Volumes/Shell/data",
    );
    expect(effectiveCatalogIndexDataDir(undefined, envFile)).toBe(
      "/Volumes/FromFile/data",
    );
    expect(effectiveCatalogIndexDataDir("", envFile)).toBe(
      "/Volumes/FromFile/data",
    );
    expect(effectiveCatalogIndexDataDir(undefined, undefined)).toBe(
      catalogIndexDataDirDefault,
    );
    expect(effectiveCatalogIndexDataDir(undefined, "OTHER=1\n")).toBe(
      catalogIndexDataDirDefault,
    );
  });

  test("the default names the CatalogIndex volume", () => {
    expect(catalogIndexDataDirDefault).toBe(
      "/Volumes/CatalogIndex/elastic-data",
    );
  });
});

describe("readEnvFileValue", () => {
  test("reads quoted, exported and commented lines; the last one wins", () => {
    const text = [
      "# WORLD_LIBRARY_DATA_DIR=/Volumes/Commented/data",
      "WORLD_LIBRARY_DATA_DIR=/Volumes/First/data",
      'export WORLD_LIBRARY_DATA_DIR="/Volumes/Quoted Name/data"',
    ].join("\n");
    expect(readEnvFileValue(text, "WORLD_LIBRARY_DATA_DIR")).toBe(
      "/Volumes/Quoted Name/data",
    );
    expect(
      readEnvFileValue(
        "WORLD_LIBRARY_DATA_DIR=/Volumes/A/data # note",
        "WORLD_LIBRARY_DATA_DIR",
      ),
    ).toBe("/Volumes/A/data");
    expect(
      readEnvFileValue("NOT_IT=/x", "WORLD_LIBRARY_DATA_DIR"),
    ).toBeUndefined();
  });
});

describe("guardCatalogIndexVolume", () => {
  test("passes the default when CatalogIndex is mounted", () => {
    expect(
      guardCatalogIndexVolume({
        shellValue: undefined,
        envFileText: undefined,
        mountTableText: macMountTable,
      }),
    ).toEqual({
      kind: "mounted",
      dataDir: catalogIndexDataDirDefault,
      volume: "/Volumes/CatalogIndex",
    });
  });

  test("refuses a .env data dir on an unmounted volume even when another volume is mounted", () => {
    const verdict = guardCatalogIndexVolume({
      shellValue: undefined,
      envFileText:
        "WORLD_LIBRARY_DATA_DIR=/Volumes/LibraryData/allthethings-elastic-data\n",
      mountTableText: macMountTable,
    });
    expect(verdict).toEqual({
      kind: "unmounted",
      dataDir: "/Volumes/LibraryData/allthethings-elastic-data",
      volume: "/Volumes/LibraryData",
    });
  });

  test("passes a data dir off /Volumes", () => {
    expect(
      guardCatalogIndexVolume({
        shellValue: offVolumeDataDir,
        envFileText: undefined,
        mountTableText: "",
      }),
    ).toEqual({ kind: "off-volume", dataDir: offVolumeDataDir });
  });
});

describe("refusalText", () => {
  test("names the cause and the repair", () => {
    expect(
      refusalText(
        {
          kind: "unmounted",
          dataDir: `${missingVolume}/data`,
          volume: missingVolume,
        },
        "index:restart",
      ),
    ).toBe(
      [
        `Refusing to run index:restart: the Catalog Index data dir ${missingVolume}/data sits on ${missingVolume}, which is not mounted.`,
        `Repair: mount ${missingVolume}, or set WORLD_LIBRARY_DATA_DIR in .env to a data dir on a mounted volume, then rerun mise run index:restart.`,
      ].join("\n"),
    );
  });
});

describe("the guard script", () => {
  function runGuard(
    cwd: string,
    dataDir: string | undefined,
  ): { code: number | null; stderr: string } {
    const env: Record<string, string | undefined> = { ...process.env };
    delete env.WORLD_LIBRARY_DATA_DIR;
    if (dataDir !== undefined) env.WORLD_LIBRARY_DATA_DIR = dataDir;
    const result = Bun.spawnSync(
      [process.execPath, "--no-env-file", guardScript, "index:start"],
      { cwd, env, stdout: "pipe", stderr: "pipe" },
    );
    return { code: result.exitCode, stderr: result.stderr.toString() };
  }

  test("refuses a data dir on a missing volume with its cause and repair", () => {
    const run = runGuard(newFolder(), `${missingVolume}/elastic-data`);
    expect(run).toEqual({
      code: 1,
      stderr: `${refusalText(
        {
          kind: "unmounted",
          dataDir: `${missingVolume}/elastic-data`,
          volume: missingVolume,
        },
        "index:start",
      )}\n`,
    });
  });

  test("refuses a missing volume named only in .env", () => {
    const folder = newFolder();
    writeFileSync(
      join(folder, ".env"),
      `WORLD_LIBRARY_DATA_DIR=${missingVolume}/elastic-data\n`,
    );
    const run = runGuard(folder, undefined);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(
      `sits on ${missingVolume}, which is not mounted.`,
    );
  });

  test("passes an existing data dir", () => {
    const folder = newFolder();
    expect(runGuard(folder, folder)).toEqual({ code: 0, stderr: "" });
  });
});

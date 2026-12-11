import { createHmac, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, realpath, stat } from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

const SIGNED_FILE_TTL_SECONDS = 900;

const mimeByExtension: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".epub": "application/epub+zip",
  ".djvu": "image/vnd.djvu",
  ".txt": "text/plain",
  ".rtf": "application/rtf",
  ".zip": "application/zip",
  ".cbz": "application/vnd.comicbook+zip",
  ".cbr": "application/vnd.comicbook-rar",
  ".mobi": "application/x-mobipocket-ebook",
  ".fb2": "application/x-fictionbook+xml",
};

function isMissingPath(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === "ENOENT"
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "path check failed";
}

function isWithinRoot(canonicalRoot: string, targetPath: string): boolean {
  return (
    targetPath === canonicalRoot ||
    targetPath.startsWith(`${canonicalRoot}${sep}`)
  );
}

async function resolveNearestExistingRealpath(
  targetPath: string,
): Promise<string | undefined> {
  let cursor = targetPath;
  for (;;) {
    try {
      return await realpath(cursor);
    } catch (error) {
      if (!isMissingPath(error)) return undefined;
      const parent = dirname(cursor);
      if (parent === cursor) return undefined;
      cursor = parent;
    }
  }
}

export function readDestinationKind(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return mimeByExtension[ext] ?? "application/octet-stream";
}

export async function resolveDestinationPath(options: {
  readonly rootDir: string | undefined;
  readonly requestedOut: string;
}): Promise<
  | {
      readonly kind: "ok";
      readonly path: string;
      readonly relativePath: string;
    }
  | { readonly kind: "config-missing"; readonly message: string }
  | { readonly kind: "invalid-input"; readonly message: string }
> {
  const trimmedRoot = options.rootDir?.trim();
  if (trimmedRoot === undefined || trimmedRoot === "") {
    return {
      kind: "config-missing",
      message:
        "Download directory is not configured: set WORLD_LIBRARY_DOWNLOAD_DIR on the MCP server.",
    };
  }
  let canonicalRoot: string;
  try {
    canonicalRoot = await realpath(resolve(trimmedRoot));
    const rootInfo = await stat(canonicalRoot);
    if (!rootInfo.isDirectory()) {
      return {
        kind: "config-missing",
        message: `Configured WORLD_LIBRARY_DOWNLOAD_DIR is not a directory: ${canonicalRoot}.`,
      };
    }
  } catch (error) {
    return {
      kind: "config-missing",
      message: `Configured WORLD_LIBRARY_DOWNLOAD_DIR is not accessible: ${errorMessage(error)}`,
    };
  }
  const trimmedOut = options.requestedOut.trim();
  if (trimmedOut === "" || trimmedOut.includes("\0")) {
    return {
      kind: "invalid-input",
      message:
        "Destination path must be a non-empty relative or confined path.",
    };
  }
  const candidate = isAbsolute(trimmedOut)
    ? resolve(trimmedOut)
    : resolve(canonicalRoot, trimmedOut);
  if (!isWithinRoot(canonicalRoot, candidate)) {
    return {
      kind: "invalid-input",
      message:
        "Destination path escapes WORLD_LIBRARY_DOWNLOAD_DIR. Pass a relative filename or subpath inside the configured download directory.",
    };
  }
  try {
    const existingInfo = await lstat(candidate);
    if (existingInfo.isSymbolicLink()) {
      return {
        kind: "invalid-input",
        message:
          "Destination path must not be a symbolic link inside WORLD_LIBRARY_DOWNLOAD_DIR.",
      };
    }
  } catch (error) {
    if (!isMissingPath(error)) {
      return {
        kind: "invalid-input",
        message: `Destination path is not accessible: ${errorMessage(error)}`,
      };
    }
  }
  const nearestReal = await resolveNearestExistingRealpath(candidate);
  if (nearestReal === undefined || !isWithinRoot(canonicalRoot, nearestReal)) {
    return {
      kind: "invalid-input",
      message:
        "Destination path resolves outside WORLD_LIBRARY_DOWNLOAD_DIR via a symbolic link.",
    };
  }
  const rel = relative(canonicalRoot, candidate).split(sep).join("/");
  return { kind: "ok", path: candidate, relativePath: rel };
}

export async function createDestinationFolder(options: {
  readonly rootDir: string | undefined;
  readonly requestedOut: string;
}): ReturnType<typeof resolveDestinationPath> {
  const confined = await resolveDestinationPath(options);
  if (confined.kind !== "ok") return confined;
  try {
    await mkdir(dirname(confined.path), { recursive: true });
  } catch (error) {
    return {
      kind: "invalid-input",
      message: `Destination folder could not be created inside WORLD_LIBRARY_DOWNLOAD_DIR: ${errorMessage(error)}`,
    };
  }
  return resolveDestinationPath(options);
}

function signRelativePath(
  relativePath: string,
  expiresAtSeconds: number,
  key: string,
): string {
  return createHmac("sha256", key)
    .update(`${relativePath}\n${String(expiresAtSeconds)}`, "utf8")
    .digest("hex");
}

function encodeRelativePath(relativePath: string): string {
  return relativePath
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export async function createDestinationLink(options: {
  readonly publicOrigin: string;
  readonly rootDir: string | undefined;
  readonly savedPath: string;
  readonly signingKey: string | undefined;
  readonly nowMs?: number | undefined;
}): Promise<string | undefined> {
  const confined = await resolveDestinationPath({
    rootDir: options.rootDir,
    requestedOut: options.savedPath,
  });
  if (confined.kind !== "ok" || confined.relativePath === "") {
    return undefined;
  }
  const base = options.publicOrigin.replace(/\/+$/, "");
  const encoded = encodeRelativePath(confined.relativePath);
  const trimmedKey = options.signingKey?.trim();
  if (trimmedKey === undefined || trimmedKey === "") {
    return `${base}/files/${encoded}`;
  }
  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const exp = nowSeconds + SIGNED_FILE_TTL_SECONDS;
  const sig = signRelativePath(confined.relativePath, exp, trimmedKey);
  return `${base}/files/${encoded}?exp=${String(exp)}&sig=${sig}`;
}

export function parseDestinationLink(options: {
  readonly relativePath: string;
  readonly url: URL;
  readonly signingKey: string;
  readonly nowMs?: number | undefined;
}): boolean {
  const rawExp = options.url.searchParams.get("exp");
  const rawSig = options.url.searchParams.get("sig");
  if (rawExp === null || rawSig === null) return false;
  if (!/^\d+$/.test(rawExp) || !/^[0-9a-f]{64}$/i.test(rawSig)) return false;
  const exp = Number.parseInt(rawExp, 10);
  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (!Number.isSafeInteger(exp) || exp < nowSeconds) return false;
  const expected = signRelativePath(
    options.relativePath,
    exp,
    options.signingKey,
  );
  return timingSafeEqual(
    Buffer.from(rawSig.toLowerCase(), "utf8"),
    Buffer.from(expected, "utf8"),
  );
}

export function createDestinationName(filePath: string): string {
  return basename(filePath).replace(/["\\\r\n]/g, "_");
}
